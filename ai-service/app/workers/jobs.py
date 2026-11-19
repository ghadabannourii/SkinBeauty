"""Suivi local des tâches d'ingestion (fondation, pas de file distribuée).

Le contrat renvoie un ``jobId`` : ici l'indexation est synchrone et le statut
est COMPLETED immédiatement. Aucun worker RabbitMQ n'est prétendu.
"""

from __future__ import annotations

import threading
import uuid
from dataclasses import dataclass

from ..models.documents import utc_now


@dataclass
class IngestJob:
    job_id: str
    source_id: str
    status: str  # PENDING | COMPLETED | DUPLICATE
    chunks_indexed: int = 0
    message: str = ""
    created_at: str = ""


class IngestJobStore:
    def __init__(self) -> None:
        self._jobs: dict[str, IngestJob] = {}
        self._lock = threading.RLock()

    def start(self, source_id: str) -> IngestJob:
        job = IngestJob(job_id=str(uuid.uuid4()), source_id=source_id, status="PENDING", created_at=utc_now())
        with self._lock:
            self._jobs[job.job_id] = job
        return job

    def finish(self, job_id: str, *, status: str, chunks_indexed: int, message: str = "") -> IngestJob:
        with self._lock:
            job = self._jobs[job_id]
            job.status = status
            job.chunks_indexed = chunks_indexed
            job.message = message
            return job

    def get(self, job_id: str) -> IngestJob | None:
        with self._lock:
            return self._jobs.get(job_id)

    def clear(self) -> None:
        with self._lock:
            self._jobs.clear()


_ingest_jobs = IngestJobStore()


def get_ingest_job_store() -> IngestJobStore:
    return _ingest_jobs
