"""Registre d'outils : schémas, rôles, audit sans PII, non-destructivité."""

from __future__ import annotations

import asyncio

import pytest

from app.core.security import AuthContext
from app.repositories.audit_log import get_audit_log
from app.tools.ingredient_rules import INGREDIENT_RULES
from app.tools.registry import (
    ToolArgumentError,
    ToolDefinition,
    ToolRegistry,
    build_default_registry,
    validate_json_schema,
)

USER = AuthContext(sub="sub-alice", roles=frozenset({"user"}), dev_mode=True)
ADMIN = AuthContext(sub="sub-admin", roles=frozenset({"admin"}))


def test_registry_contains_exactly_seven_tools():
    assert build_default_registry().names() == sorted(
        [
            "get_user_skin_profile",
            "get_current_routine",
            "get_ingredient_information",
            "check_ingredient_conflicts",
            "get_analysis_history",
            "explain_skin_analysis",
            "suggest_routine_improvements",
        ]
    )


def test_all_tools_are_read_only():
    registry = build_default_registry()
    assert all(registry.get(name) and not registry.get(name).destructive for name in registry.names())


def test_destructive_tool_cannot_be_registered():
    registry = ToolRegistry()
    with pytest.raises(ValueError, match="destructif"):
        registry.register(
            ToolDefinition(
                name="delete_everything",
                description="interdit",
                parameters={"type": "object", "properties": {}},
                allowed_roles=frozenset({"admin"}),
                handler=None,
                destructive=True,
            )
        )


def test_valid_arguments_accepted():
    schema = {"type": "object", "properties": {"ingredient": {"type": "string", "minLength": 1}}, "required": ["ingredient"], "additionalProperties": False}
    validate_json_schema({"ingredient": "Retinol"}, schema)


def test_extra_userid_arguments_rejected():
    schema = {"type": "object", "properties": {"ingredient": {"type": "string"}}, "additionalProperties": False}
    with pytest.raises(ToolArgumentError):
        validate_json_schema({"ingredient": "Retinol", "userId": 1}, schema)


def test_missing_required_argument_rejected():
    schema = {"type": "object", "properties": {"ingredient": {"type": "string"}}, "required": ["ingredient"]}
    with pytest.raises(ToolArgumentError):
        validate_json_schema({}, schema)


def test_wrong_type_rejected():
    with pytest.raises(ToolArgumentError):
        validate_json_schema("pas un objet", {"type": "object", "properties": {}})


def test_enum_and_bounds_enforced():
    with pytest.raises(ToolArgumentError):
        validate_json_schema(150, {"type": "integer", "minimum": 0, "maximum": 100})
    with pytest.raises(ToolArgumentError):
        validate_json_schema("IVV", {"type": "string", "enum": ["I", "IV"]})


def test_role_allowlist_user_denied_admin_allowed():
    registry = build_default_registry()
    allowed_user, denied_user = registry.authorize(["get_analysis_history"], USER)
    assert allowed_user == []
    assert denied_user[0]["reason"] == "ROLE_NOT_ALLOWED"
    allowed_admin, denied_admin = registry.authorize(["get_analysis_history"], ADMIN)
    assert allowed_admin == ["get_analysis_history"]
    assert denied_admin == []


def test_execute_unknown_tool_logs_denial():
    registry = build_default_registry()
    result = asyncio.run(registry.execute("drop_table", {}, USER, "req-1"))
    assert result.decision == "DENIED"
    assert result.reason == "UNKNOWN_TOOL"
    assert get_audit_log().list()[-1].decision == "DENIED"


def test_execute_rejects_identity_argument_and_logs():
    registry = build_default_registry()
    result = asyncio.run(
        registry.execute("get_ingredient_information", {"ingredient": "Retinol", "sub": "victim"}, USER, "req-2")
    )
    assert result.decision == "DENIED"
    assert result.reason == "INVALID_ARGUMENTS"
    assert get_audit_log().list()[-1].sub_fingerprint


def test_audit_has_no_raw_sub_or_prompt():
    registry = build_default_registry()
    asyncio.run(registry.execute("get_ingredient_information", {"ingredient": "Retinol"}, USER, "req-3"))
    event = get_audit_log().list()[-1]
    serialized = str(event)
    assert "sub-alice" not in serialized
    assert "Retinol" not in serialized  # seules les clés d'arguments sont journalisées
    assert event.action == "get_ingredient_information"
    assert event.decision == "ALLOWED"


def test_conflict_tool_is_explanation_only():
    registry = build_default_registry()
    result = asyncio.run(
        registry.execute(
            "check_ingredient_conflicts",
            {"ingredients": ["Retinol", "AHA/BHA"], "period": "PM"},
            USER,
            "req-4",
        )
    )
    assert result.decision == "ALLOWED"
    assert result.result["count"] == 1
    assert result.result["conflicts"][0]["severity"] == "high"
    assert result.result["decision"] == "EXPLANATION_ONLY"
    assert result.result["authoritative"] is False
    assert "alert_created" not in result.result


def test_ingredient_rules_snapshot_has_eight_rules():
    assert len(INGREDIENT_RULES) == 8
    assert sum(1 for rule in INGREDIENT_RULES if rule["severity"] == "high") == 2


def test_unknown_ingredient_is_not_invented():
    registry = build_default_registry()
    result = asyncio.run(
        registry.execute("get_ingredient_information", {"ingredient": "ingrédient inexistant xyz"}, USER, "req-5")
    )
    assert result.result["available"] is False
    assert "role" not in result.result


def test_unavailable_tools_do_not_invent_profile_data():
    registry = build_default_registry()
    result = asyncio.run(registry.execute("get_user_skin_profile", {}, USER, "req-6"))
    assert result.result["available"] is False
    assert "skin_score" not in result.result
    assert result.result["owner"] == "current_authenticated_user"


def test_suggestions_require_confirmation_and_no_write():
    registry = build_default_registry()
    conflict = {
        "ingredient_a": "Retinol",
        "ingredient_b": "AHA/BHA",
        "severity": "high",
        "recommendation": "Alterner les soirs.",
    }
    result = asyncio.run(
        registry.execute("suggest_routine_improvements", {"conflicts": [conflict]}, USER, "req-7")
    )
    assert result.result["requires_user_confirmation"] is True
    assert result.result["writes_data"] is False
    assert result.result["authoritative_engine"] == "routine-ms"
