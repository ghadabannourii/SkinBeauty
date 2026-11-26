"""Explication d'analyses et scripts d'exploitation (tout est mocké)."""

from __future__ import annotations

import argparse
import asyncio
import runpy
from collections import Counter
from pathlib import Path

import pytest

from app.services.ollama_client import OllamaClient
from scripts import check_ollama, evaluate_rag, ingest_documents
from scripts.evaluate_rag import EvaluationReport, evaluate, format_report, load_dataset

KB = Path(__file__).resolve().parent.parent / "knowledge_base"

SNAPSHOT = {
    "skinType": "II",
    "skinScore": 45,
    "conflicts": [
        {
            "ingredientA": "Retinol",
            "ingredientB": "AHA/BHA",
            "severity": "high",
            "recommendation": "Alterner les soirs.",
        }
    ],
    "ruleVersion": "routine-ms-snapshot-v1",
}


async def test_explain_without_snapshot_refuses(dev_client, mock_llm):
    response = await dev_client.post(
        "/api/v1/ai/analysis/explain", json={"language": "fr", "analysisId": "a-1"}
    )
    assert response.status_code == 422
    assert response.json()["code"] == "INSUFFICIENT_EVIDENCE"
    assert mock_llm == []


async def test_explain_without_ollama_returns_503(dev_client):
    response = await dev_client.post(
        "/api/v1/ai/analysis/explain", json={"language": "fr", "snapshot": SNAPSHOT}
    )
    assert response.status_code == 503
    assert response.json()["code"] == "SERVICE_UNAVAILABLE"


async def test_explain_with_snapshot_and_mocked_llm(dev_client, mock_llm):
    response = await dev_client.post(
        "/api/v1/ai/analysis/explain",
        json={"language": "fr", "analysisId": "a-1", "snapshot": SNAPSHOT},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "EXPLAINED"
    assert body["ruleVersion"] == "routine-ms-snapshot-v1"
    assert body["analysisId"] == "a-1"
    assert "diagnostic" in body["text"].lower()
    assert body["devMode"] is True


async def test_explain_treats_facts_as_untrusted_data(dev_client, mock_llm):
    await dev_client.post(
        "/api/v1/ai/analysis/explain", json={"language": "fr", "snapshot": SNAPSHOT}
    )
    prompt = "\n".join(message["content"] for message in mock_llm[0])
    assert "<untrusted_data>" in prompt
    assert "skin_score" in prompt
    assert "routines" in prompt.lower() or "routine" in prompt.lower()


async def test_explain_rejects_unknown_field(dev_client, mock_llm):
    response = await dev_client.post(
        "/api/v1/ai/analysis/explain",
        json={"language": "fr", "snapshot": SNAPSHOT, "userId": 1},
    )
    assert response.status_code == 400


async def test_explain_never_invents_missing_fields(dev_client, mock_llm):
    response = await dev_client.post(
        "/api/v1/ai/analysis/explain", json={"language": "fr", "snapshot": {"skinType": "I"}}
    )
    assert response.status_code == 200
    assert response.json()["ruleVersion"] == "inconnue"
    assert response.json()["routineId"] is None


class FakeRetriever:
    def __init__(self, mapping):
        self.mapping = mapping

    async def __call__(self, question):
        return self.mapping[question]


def fake_chunk(source_id, score):
    from app.models.documents import DocumentChunk, RetrievedChunk

    chunk = DocumentChunk(
        chunk_id=f"{source_id}-c1",
        source_id=source_id,
        text="texte",
        metadata={"title": "t", "content_hash": "h", "source_id": source_id, "license": "l", "validated_by": "v", "version": "1", "language": "fr", "source_type": "txt", "path_or_url": "p", "section": "s", "ingested_at": "now"},
        embedding=[1.0],
    )
    return RetrievedChunk(chunk=chunk, score=score)


async def test_evaluate_metrics_are_computed_correctly():
    dataset = [
        {"question": "q1", "relevant_source_ids": ["s1"], "expected_refusal": False},
        {"question": "q2", "relevant_source_ids": ["s2"], "expected_refusal": False},
        {"question": "out", "relevant_source_ids": [], "expected_refusal": True},
    ]
    retriever = FakeRetriever(
        {
            "q1": [fake_chunk("s1", 0.9), fake_chunk("s2", 0.5)],
            "q2": [fake_chunk("s2", 0.9)],
            "out": [],
        }
    )
    report = await evaluate(retriever, dataset, k=2)
    assert report.precision_at_k == 0.75  # (1/2 + 1/2) / 2
    assert report.recall_at_k == 1.0
    assert report.mrr == 1.0
    assert report.sourced_rate == 1.0
    assert report.refusal_rate == 1.0


async def test_evaluate_handles_missed_and_bad_refusals():
    dataset = [
        {"question": "q1", "relevant_source_ids": ["s1"], "expected_refusal": False},
        {"question": "out", "relevant_source_ids": [], "expected_refusal": True},
    ]
    retriever = FakeRetriever({"q1": [fake_chunk("other", 0.2)], "out": [fake_chunk("s1", 0.2)]})
    report = await evaluate(retriever, dataset, k=5)
    assert report.precision_at_k == 0.0
    assert report.sourced_rate == 0.0
    assert report.refusal_rate == 0.0


def test_golden_dataset_contains_in_corpus_and_out_of_corpus_cases():
    cases = load_dataset(KB / "golden_dataset.json")
    assert len(cases) >= 8
    assert any(case["expected_refusal"] for case in cases)
    assert any(not case["expected_refusal"] for case in cases)


def test_golden_dataset_has_50_cases_with_required_distribution():
    cases = load_dataset(KB / "golden_dataset.json")
    counts = Counter(case["category"] for case in cases)
    assert len(cases) >= 50
    assert counts == {"conflict": 20, "routine": 15, "fitzpatrick": 10, "refusal": 5}
    assert all(case["relevant_source_ids"] for case in cases if case["category"] == "fitzpatrick")


def test_report_states_targets_are_provisional():
    report = EvaluationReport(5, 8, 0.5, 0.5, 0.5, 0.5, 0.5, 2, 6)
    text = format_report(report)
    assert "PROVISOIRES" in text
    assert "Precision@5 = 0.500" in text
    assert "proxy" in text
    assert "NEEDS_VALIDATION" in text
    assert "ATTEINTE" not in text


def test_live_report_only_claims_targets_after_real_execution():
    offline = EvaluationReport(5, 50, 0.9, 0.9, 0.9, 0.9, 0.9, 5, 45)
    live = EvaluationReport(5, 50, 0.9, 0.9, 0.9, 0.9, 0.9, 5, 45, live=True)
    assert "ATTEINTE" not in format_report(offline)
    assert "P@5 >= 0.700 : ATTEINTE" in format_report(live)
    assert "Refus >= 0.500 : ATTEINTE" in format_report(live)


async def test_live_mode_refuses_without_real_ollama(monkeypatch):
    async def unavailable(self):
        return {"available": False, "models": [], "reason": "unavailable"}

    monkeypatch.setattr(OllamaClient, "health", unavailable)
    with pytest.raises(RuntimeError, match="Ollama réel"):
        await evaluate_rag.run(k=5, dataset_path=KB / "golden_dataset.json", live=True)


async def test_check_ollama_script_without_ollama(settings, monkeypatch):
    monkeypatch.setattr(check_ollama, "get_settings", lambda: settings)
    assert await check_ollama.main() == 1


async def test_ingest_documents_script_offline(settings, monkeypatch):
    monkeypatch.setattr(ingest_documents, "get_settings", lambda: settings)
    args = argparse.Namespace(
        file=str(KB / "skin_knowledge_sample.md"),
        source_id="script-source",
        title="Fiche PFE",
        version="1.0",
        language="fr",
        license="PFE-interne",
        validated_by="equipe-pfe",
        section="général",
        path_or_url="unit://script",
    )
    assert await ingest_documents.run(args) == 0


async def test_evaluate_rag_script_runs_offline():
    report = await evaluate_rag.run(k=5, dataset_path=KB / "golden_dataset.json")
    values = report.as_dict()
    assert all(0.0 <= value <= 1.0 for key, value in values.items() if key != "k" and key != "cases")
    assert values["cases"] == 50


def test_documented_script_invocations_import_app():
    """Regression : les commandes `python scripts/<f>.py` du README doivent
    s'exécuter telles quelles. `runpy.run_path` reproduit le sys.path de cette
    invocation (scripts/ en tête) sans lancer le `main()` protégé ni ouvrir de
    sous-processus — sans bootstrap, `import app` lève ModuleNotFoundError.
    """
    root = Path(__file__).resolve().parent.parent
    for name in ("check_ollama", "ingest_documents", "evaluate_rag"):
        namespace = runpy.run_path(
            str(root / "scripts" / f"{name}.py"), run_name="__import_check__"
        )
        assert callable(namespace.get("main")) or callable(namespace.get("run"))
