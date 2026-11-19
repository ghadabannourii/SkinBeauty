"""Registre d'outils explicite et non destructif.

Sécurité :
- le LLM peut DEMANDER un outil, le backend DÉCIDE (rôle, schéma, ownership) ;
- l'utilisateur est résolu depuis le sub du JWT (ToolContext), jamais depuis
  un argument du modèle — tout argument d'identité est rejeté ;
- aucun outil n'accède directement à MySQL/MongoDB et aucun n'est destructif ;
- chaque décision est auditée sans PII.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from ..core.security import AuthContext
from ..repositories.audit_log import get_audit_log
from .ingredient_rules import INGREDIENT_INFORMATION, INGREDIENT_RULES, RULE_VERSION

logger = logging.getLogger("ai.tools")

_IDENTITY_KEYS = {"userid", "user_id", "usersub", "user_sub", "sub", "ownerid", "owner_id", "keycloaksubject"}
UserResolver = AuthContext
ToolHandler = Callable[[UserResolver, dict[str, Any]], Awaitable[dict[str, Any]]]


class ToolArgumentError(ValueError):
    pass


class ToolNotAllowedError(PermissionError):
    pass


@dataclass(frozen=True)
class ToolDefinition:
    name: str
    description: str
    parameters: dict[str, Any]
    allowed_roles: frozenset[str]
    handler: ToolHandler
    destructive: bool = False


@dataclass
class ToolExecution:
    name: str
    decision: str  # ALLOWED | DENIED
    reason: str = ""
    result: dict[str, Any] = field(default_factory=dict)
    result_summary: str = ""

    def as_dto(self) -> dict[str, str]:
        return {
            "name": self.name,
            "decision": self.decision,
            "reason": self.reason,
            "result_summary": self.result_summary,
        }


def _reject_identity_arguments(value: Any, path: str = "") -> None:
    """Rejette récursivement tout argument permettant de choisir un propriétaire."""
    if isinstance(value, dict):
        for key, nested in value.items():
            if str(key).casefold().replace("-", "_") in _IDENTITY_KEYS:
                raise ToolArgumentError(f"argument d'identité interdit: {path + key}")
            _reject_identity_arguments(nested, f"{path}{key}.")
    elif isinstance(value, list):
        for index, nested in enumerate(value):
            _reject_identity_arguments(nested, f"{path}{index}.")


def validate_json_schema(arguments: dict[str, Any], schema: dict[str, Any], path: str = "$") -> None:
    """Validation JSON Schema minimale (objets, tableaux, scalars, enum, bornes)."""
    expected = schema.get("type")
    if expected == "object":
        if not isinstance(arguments, dict):
            raise ToolArgumentError(f"{path}: objet attendu")
        for key in schema.get("required", []):
            if key not in arguments:
                raise ToolArgumentError(f"{path}: champ requis manquant: {key}")
        properties = schema.get("properties", {})
        if schema.get("additionalProperties") is False:
            unknown = set(arguments) - set(properties)
            if unknown:
                raise ToolArgumentError(f"{path}: champs non autorisés: {sorted(unknown)}")
        for key, value in arguments.items():
            if key in properties:
                validate_json_schema(value, properties[key], f"{path}.{key}")
    elif expected == "array":
        if not isinstance(arguments, list):
            raise ToolArgumentError(f"{path}: tableau attendu")
        if "minItems" in schema and len(arguments) < schema["minItems"]:
            raise ToolArgumentError(f"{path}: trop peu d'éléments")
        if "maxItems" in schema and len(arguments) > schema["maxItems"]:
            raise ToolArgumentError(f"{path}: trop d'éléments")
        if "items" in schema:
            for index, item in enumerate(arguments):
                validate_json_schema(item, schema["items"], f"{path}[{index}]")
    elif expected == "string":
        if not isinstance(arguments, str):
            raise ToolArgumentError(f"{path}: chaîne attendue")
        if "enum" in schema and arguments not in schema["enum"]:
            raise ToolArgumentError(f"{path}: valeur hors enum")
        if "minLength" in schema and len(arguments) < schema["minLength"]:
            raise ToolArgumentError(f"{path}: trop court")
        if "maxLength" in schema and len(arguments) > schema["maxLength"]:
            raise ToolArgumentError(f"{path}: trop long")
    elif expected in {"integer", "number"}:
        if isinstance(arguments, bool) or not isinstance(arguments, (int, float)):
            raise ToolArgumentError(f"{path}: nombre attendu")
        if expected == "integer" and not isinstance(arguments, int):
            raise ToolArgumentError(f"{path}: entier attendu")
        if "minimum" in schema and arguments < schema["minimum"]:
            raise ToolArgumentError(f"{path}: valeur minimale non respectée")
        if "maximum" in schema and arguments > schema["maximum"]:
            raise ToolArgumentError(f"{path}: valeur maximale non respectée")
    elif expected == "boolean" and not isinstance(arguments, bool):
        raise ToolArgumentError(f"{path}: booléen attendu")


def _unavailable(name: str) -> dict[str, Any]:
    return {
        "tool": name,
        "available": False,
        "reason": "Adaptateur source de vérité non configuré dans cette fondation (aucune donnée n'est inventée).",
        "owner": "current_authenticated_user",
    }


async def _get_user_skin_profile(ctx: UserResolver, args: dict[str, Any]) -> dict[str, Any]:
    return _unavailable("get_user_skin_profile")


async def _get_current_routine(ctx: UserResolver, args: dict[str, Any]) -> dict[str, Any]:
    return _unavailable("get_current_routine")


async def _get_ingredient_information(ctx: UserResolver, args: dict[str, Any]) -> dict[str, Any]:
    key = str(args["ingredient"]).casefold().strip()
    fact = INGREDIENT_INFORMATION.get(key)
    if fact is None:
        return {"available": False, "reason": "Ingrédient absent de la base validée.", "ingredient": key}
    return {"available": True, **fact, "rule_version": RULE_VERSION}


async def _check_ingredient_conflicts(ctx: UserResolver, args: dict[str, Any]) -> dict[str, Any]:
    ingredients = {item.casefold() for item in args["ingredients"]}
    conflicts = [
        dict(rule)
        for rule in INGREDIENT_RULES
        if rule["ingredient_a"].casefold() in ingredients and rule["ingredient_b"].casefold() in ingredients
    ]
    return {
        "available": True,
        "conflicts": conflicts,
        "count": len(conflicts),
        "rule_version": RULE_VERSION,
        "authoritative": False,
        "source": "routine_ms_rule_snapshot",
        "decision": "EXPLANATION_ONLY",
        "note": "routine-ms reste source de vérité ; aucun conflit n'est créé ni aucune alerte émise ici.",
    }


async def _get_analysis_history(ctx: UserResolver, args: dict[str, Any]) -> dict[str, Any]:
    return _unavailable("get_analysis_history")


async def _explain_skin_analysis(ctx: UserResolver, args: dict[str, Any]) -> dict[str, Any]:
    """Ne fait que renvoyer les faits transmis : aucun score n'est deviné."""
    return {
        "available": True,
        "skin_type": args.get("skin_type"),
        "skin_score": args.get("skin_score"),
        "conflicts": args.get("conflicts", []),
        "invented_values": False,
        "rule_version": args.get("rule_version", RULE_VERSION),
    }


async def _suggest_routine_improvements(ctx: UserResolver, args: dict[str, Any]) -> dict[str, Any]:
    suggestions = [
        {
            "ingredient_a": item.get("ingredient_a"),
            "ingredient_b": item.get("ingredient_b"),
            "suggestion": item.get("recommendation"),
        }
        for item in args.get("conflicts", [])
    ]
    return {
        "available": True,
        "suggestions": suggestions,
        "requires_user_confirmation": True,
        "writes_data": False,
        "authoritative_engine": "routine-ms",
        "decision": "EXPLANATION_ONLY",
    }


def _object(properties: dict[str, Any], required: list[str] | None = None) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": properties,
        "required": required or [],
        "additionalProperties": False,
    }


_CONFLICT_ITEM = _object(
    {
        "ingredient_a": {"type": "string", "minLength": 1, "maxLength": 80},
        "ingredient_b": {"type": "string", "minLength": 1, "maxLength": 80},
        "severity": {"type": "string", "enum": ["low", "medium", "high"]},
        "recommendation": {"type": "string", "minLength": 1, "maxLength": 300},
    },
    ["ingredient_a", "ingredient_b", "severity", "recommendation"],
)


def build_default_registry() -> "ToolRegistry":
    """Les 7 outils du contrat, tous en lecture seule."""
    user_admin = frozenset({"user", "admin"})
    registry = ToolRegistry()
    definitions = [
        ToolDefinition(
            name="get_user_skin_profile",
            description="Profil cutané déclaré (lecture seule).",
            parameters=_object({}),
            allowed_roles=user_admin,
            handler=_get_user_skin_profile,
        ),
        ToolDefinition(
            name="get_current_routine",
            description="Routine courante (lecture seule).",
            parameters=_object({}),
            allowed_roles=user_admin,
            handler=_get_current_routine,
        ),
        ToolDefinition(
            name="get_ingredient_information",
            description="Information validée sur un ingrédient.",
            parameters=_object({"ingredient": {"type": "string", "minLength": 1, "maxLength": 80}}, ["ingredient"]),
            allowed_roles=user_admin,
            handler=_get_ingredient_information,
        ),
        ToolDefinition(
            name="check_ingredient_conflicts",
            description="Snapshot déterministe des conflits, pour explication uniquement.",
            parameters=_object(
                {
                    "ingredients": {"type": "array", "items": {"type": "string", "minLength": 1, "maxLength": 80}, "minItems": 2, "maxItems": 10},
                    "period": {"type": "string", "enum": ["AM", "PM"]},
                },
                ["ingredients"],
            ),
            allowed_roles=user_admin,
            handler=_check_ingredient_conflicts,
        ),
        ToolDefinition(
            name="get_analysis_history",
            description="Historique des analyses (lecture seule, rôle admin).",
            parameters=_object({"limit": {"type": "integer", "minimum": 1, "maximum": 20}}),
            allowed_roles=frozenset({"admin"}),
            handler=_get_analysis_history,
        ),
        ToolDefinition(
            name="explain_skin_analysis",
            description="Reformule des faits d'analyse fournis par la source de vérité.",
            parameters=_object(
                {
                    "skin_type": {"type": "string", "enum": ["I", "II", "III", "IV", "V", "VI"]},
                    "skin_score": {"type": "integer", "minimum": 0, "maximum": 100},
                    "conflicts": {"type": "array", "items": _CONFLICT_ITEM, "maxItems": 30},
                    "rule_version": {"type": "string", "maxLength": 60},
                }
            ),
            allowed_roles=user_admin,
            handler=_explain_skin_analysis,
        ),
        ToolDefinition(
            name="suggest_routine_improvements",
            description="Suggestions non contraignantes issues des règles ; confirmation requise.",
            parameters=_object({"conflicts": {"type": "array", "items": _CONFLICT_ITEM, "maxItems": 30}}, ["conflicts"]),
            allowed_roles=user_admin,
            handler=_suggest_routine_improvements,
        ),
    ]
    for definition in definitions:
        registry.register(definition)
    return registry


class ToolRegistry:
    def __init__(self) -> None:
        self._tools: dict[str, ToolDefinition] = {}

    def register(self, definition: ToolDefinition) -> None:
        if definition.destructive:
            raise ValueError("Aucun outil destructif n'est autorisé dans ce registre.")
        self._tools[definition.name] = definition

    def names(self) -> list[str]:
        return sorted(self._tools)

    def get(self, name: str) -> ToolDefinition | None:
        return self._tools.get(name)

    def authorize(self, names: list[str], ctx: UserResolver) -> tuple[list[str], list[dict[str, str]]]:
        """Décide quels outils peuvent être exécutés, avant tout appel."""
        allowed: list[str] = []
        denied: list[dict[str, str]] = []
        for name in dict.fromkeys(names):
            definition = self._tools.get(name)
            if definition is None:
                denied.append({"name": name, "decision": "DENIED", "reason": "UNKNOWN_TOOL"})
            elif definition.destructive or not any(ctx.has_role(role) for role in definition.allowed_roles):
                denied.append({"name": name, "decision": "DENIED", "reason": "ROLE_NOT_ALLOWED"})
                get_metrics_tool_denied()
            else:
                allowed.append(name)
        return allowed, denied

    async def execute(self, name: str, arguments: dict[str, Any], ctx: UserResolver, request_id: str) -> ToolExecution:
        definition = self._tools.get(name)
        if definition is None:
            self._audit(ctx, request_id, name, "DENIED", tuple(arguments), "unknown_tool")
            return ToolExecution(name=name, decision="DENIED", reason="UNKNOWN_TOOL")
        if definition.destructive or not any(ctx.has_role(role) for role in definition.allowed_roles):
            get_metrics_tool_denied()
            self._audit(ctx, request_id, name, "DENIED", tuple(arguments), "role_not_allowed")
            return ToolExecution(name=name, decision="DENIED", reason="ROLE_NOT_ALLOWED")
        try:
            _reject_identity_arguments(arguments)
            validate_json_schema(arguments, definition.parameters)
        except ToolArgumentError as exc:
            self._audit(ctx, request_id, name, "DENIED", tuple(arguments), "invalid_arguments")
            return ToolExecution(name=name, decision="DENIED", reason="INVALID_ARGUMENTS")
        # sub injecté par le backend uniquement ; l'outil ne reçoit aucun userId.
        result = await definition.handler(ctx, arguments)
        summary = f"keys={len(result)}" + (f";count={result['count']}" if isinstance(result.get("count"), int) else "")
        self._audit(ctx, request_id, name, "ALLOWED", tuple(arguments), summary)
        return ToolExecution(name=name, decision="ALLOWED", result=result, result_summary=summary)

    def _audit(self, ctx: UserResolver, request_id: str, name: str, decision: str, keys: tuple[str, ...], summary: str) -> None:
        get_audit_log().record(
            request_id=request_id,
            event_type="tool_call",
            action=name,
            decision=decision,
            sub=ctx.sub,
            argument_keys=keys,
            result_summary=summary,
        )
        logger.info("tool_call tool=%s decision=%s", name, decision)


def get_metrics_tool_denied() -> None:
    from ..core.middleware import get_metrics

    get_metrics().tool_denied += 1


_registry: ToolRegistry | None = None


def get_tool_registry() -> ToolRegistry:
    global _registry
    if _registry is None:
        _registry = build_default_registry()
    return _registry


def reset_tool_registry() -> None:
    global _registry
    _registry = None
