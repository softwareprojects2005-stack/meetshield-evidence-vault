"""Deterministic hashes and a metadata-only local experiment registry."""

from __future__ import annotations

import hashlib
import importlib.metadata
import json
import os
import platform
import re
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path, PureWindowsPath
from typing import Any, Mapping

import yaml
from jsonschema import Draft202012Validator

from .manifest import canonical_json_bytes


_RUN_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "schemas" / "experiment_run.schema.json"
_RUN_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
_SECRET_PATTERN = re.compile(
    r"(?i)(?:\b(?:api[_-]?key|access[_-]?token|password|secret|authorization)"
    r"\b\s*[:=]\s*\S+|\bbearer\s+\S+|\bsk-[A-Za-z0-9_-]{20,}\b)"
)
_RAW_MEDIA_SUFFIXES = {
    ".aac",
    ".avi",
    ".flac",
    ".m4a",
    ".mkv",
    ".mov",
    ".mp3",
    ".mp4",
    ".mpeg",
    ".mpg",
    ".ogg",
    ".wav",
    ".webm",
    ".wmv",
}
_FORBIDDEN_KEYS = {
    "raw_media",
    "media_bytes",
    "audio_samples",
    "waveform",
    "video_frames",
    "frame_pixels",
    "face_image",
    "biometric_signal",
    "access_token",
    "api_key",
    "password",
    "secret",
}
_IMMUTABLE_RUN_FIELDS = (
    "run_id",
    "timestamp_utc",
    "modality",
    "dataset_name",
    "dataset_version",
    "split_manifest_sha256",
    "dataset_manifest_sha256",
    "preprocessing_version",
    "model_architecture",
    "checkpoint_sha256",
    "configuration_sha256",
    "random_seed",
    "scope",
)
_ALLOWED_STATUS_TRANSITIONS = {
    "PLANNED": {"RUNNING", "ABORTED"},
    "RUNNING": {"RUNNING", "SUCCEEDED", "FAILED", "ABORTED"},
    "SUCCEEDED": set(),
    "FAILED": set(),
    "ABORTED": set(),
}


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def sha256_json(value: Any) -> str:
    return sha256_bytes(canonical_json_bytes(value))


def sha256_file(path: Path) -> str:
    if not path.is_file():
        raise FileNotFoundError(f"Cannot hash missing file: {path}")
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


class _UniqueKeySafeLoader(yaml.SafeLoader):
    pass


def _construct_unique_mapping(
    loader: _UniqueKeySafeLoader, node: yaml.MappingNode, deep: bool = False
) -> dict[Any, Any]:
    mapping: dict[Any, Any] = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if key in mapping:
            raise ValueError(f"Duplicate YAML configuration key: {key}")
        mapping[key] = loader.construct_object(value_node, deep=deep)
    return mapping


_UniqueKeySafeLoader.add_constructor(
    yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _construct_unique_mapping
)


def load_yaml_config(path: Path) -> dict[str, Any]:
    with path.open(encoding="utf-8") as config_file:
        value = yaml.load(config_file, Loader=_UniqueKeySafeLoader)
    if not isinstance(value, dict):
        raise ValueError("Research configuration must have a YAML mapping at its root.")
    canonical_json_bytes(value)
    return value


def hash_yaml_config(path: Path) -> str:
    return sha256_json(load_yaml_config(path))


def capture_hardware_metadata() -> dict[str, Any]:
    cpu_model = platform.processor() or os.environ.get("PROCESSOR_IDENTIFIER") or "unavailable"
    logical_cores = os.cpu_count()
    if logical_cores is None:
        raise RuntimeError("Unable to determine the local logical CPU count.")

    gpu_model: str | None = None
    gpu_memory_bytes: int | None = None
    probe_status = "UNAVAILABLE"
    probe_error: str | None = None
    nvidia_smi = shutil.which("nvidia-smi")
    if nvidia_smi:
        try:
            result = subprocess.run(
                [
                    nvidia_smi,
                    "--query-gpu=name,memory.total",
                    "--format=csv,noheader,nounits",
                ],
                check=False,
                capture_output=True,
                text=True,
                timeout=5,
                shell=False,
            )
        except subprocess.TimeoutExpired:
            probe_status = "FAILED"
            probe_error = "TIMEOUT"
        else:
            if result.returncode != 0:
                probe_status = "FAILED"
                probe_error = f"EXIT_{result.returncode}"
            else:
                devices: list[tuple[str, int]] = []
                for line in result.stdout.splitlines():
                    fields = [field.strip() for field in line.split(",", maxsplit=1)]
                    if len(fields) != 2 or not fields[0] or not fields[1].isdigit():
                        continue
                    devices.append((fields[0], int(fields[1]) * 1024 * 1024))
                if devices:
                    gpu_model = "; ".join(name for name, _ in devices)
                    gpu_memory_bytes = sum(memory for _, memory in devices)
                    probe_status = "AVAILABLE"
                elif result.stdout.strip():
                    probe_status = "FAILED"
                    probe_error = "UNRECOGNIZED_OUTPUT"
                else:
                    probe_status = "UNAVAILABLE"

    return {
        "cpu_model": cpu_model,
        "cpu_logical_cores": logical_cores,
        "gpu_model": gpu_model,
        "gpu_memory_bytes": gpu_memory_bytes,
        "gpu_probe_status": probe_status,
        "gpu_probe_error_code": probe_error,
    }


def capture_software_metadata() -> dict[str, Any]:
    distributions = ("jsonschema", "PyYAML")
    versions: dict[str, str] = {}
    for distribution in distributions:
        versions[distribution] = importlib.metadata.version(distribution)
    return {
        "python_version": platform.python_version(),
        "dependency_versions": versions,
    }


def _assert_metadata_only(value: Any, path: str = "$") -> None:
    if isinstance(value, Mapping):
        for key, child in value.items():
            normalized_key = str(key).casefold().replace("-", "_")
            if normalized_key in _FORBIDDEN_KEYS:
                raise ValueError(f"Sensitive or media payload field is prohibited at {path}.{key}.")
            _assert_metadata_only(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _assert_metadata_only(child, f"{path}[{index}]")
    elif isinstance(value, str):
        if _SECRET_PATTERN.search(value):
            raise ValueError(f"Secret-like value is prohibited at {path}.")


def validate_experiment_run(run: Mapping[str, Any]) -> None:
    payload = canonical_json_bytes(run)
    if len(payload) > 1024 * 1024:
        raise ValueError("Experiment metadata exceeds the 1 MiB local record limit.")
    _assert_metadata_only(run)
    with _RUN_SCHEMA_PATH.open(encoding="utf-8") as schema_file:
        schema = json.load(schema_file)
    Draft202012Validator.check_schema(schema)
    Draft202012Validator(schema, format_checker=Draft202012Validator.FORMAT_CHECKER).validate(run)
    for artifact in run["artifact_references"]:
        relative = artifact["relative_path"]
        windows_path = PureWindowsPath(relative)
        if (
            Path(relative).is_absolute()
            or windows_path.is_absolute()
            or windows_path.drive
            or ".." in Path(relative).parts
            or ".." in windows_path.parts
        ):
            raise ValueError("Artifact references must stay relative to the local registry.")
        if Path(relative).suffix.casefold() in _RAW_MEDIA_SUFFIXES:
            raise ValueError("Artifact references must not point to raw media files.")
    if run["execution_status"] == "FAILED" and run["error_details"] is None:
        raise ValueError("Failed runs must include a bounded, sanitized error summary.")
    if run["execution_status"] != "FAILED" and run["error_details"] is not None:
        raise ValueError("Error details are only valid for failed runs.")


class ExperimentRegistry:
    """Write JSON-only run metadata beneath a local, non-UNC directory."""

    def __init__(self, root: Path | None = None) -> None:
        configured = root or Path(
            os.environ.get(
                "MEETSHIELD_RESEARCH_HOME",
                str(Path.home() / ".meetshield" / "research"),
            )
        ) / "runs"
        raw_path = str(configured.expanduser())
        windows_path = PureWindowsPath(raw_path)
        if raw_path.startswith(("\\\\", "//")) or windows_path.drive.startswith("\\\\"):
            raise ValueError("Research run metadata must use local storage, not a network share.")
        self.root = Path(raw_path).expanduser().resolve()

    def _run_path(self, run_id: str) -> Path:
        if not _RUN_ID_PATTERN.fullmatch(run_id):
            raise ValueError("Run IDs must use letters, digits, dot, underscore, or hyphen.")
        return self.root / f"{run_id}.json"

    def create(self, run: Mapping[str, Any]) -> Path:
        validate_experiment_run(run)
        self.root.mkdir(parents=True, exist_ok=True)
        destination = self._run_path(run["run_id"])
        payload = canonical_json_bytes(run) + b"\n"
        if destination.exists():
            if destination.read_bytes() == payload:
                return destination
            raise FileExistsError(f"Run ID already exists with different metadata: {run['run_id']}")
        self._atomic_write(destination, payload)
        return destination

    def update(self, run: Mapping[str, Any]) -> Path:
        validate_experiment_run(run)
        destination = self._run_path(run["run_id"])
        if not destination.is_file():
            raise FileNotFoundError(f"Cannot resume unknown run ID: {run['run_id']}")
        previous = json.loads(destination.read_text(encoding="utf-8"))
        for field in _IMMUTABLE_RUN_FIELDS:
            if previous[field] != run[field]:
                raise ValueError(f"Run field cannot change during resume: {field}")
        previous_status = previous["execution_status"]
        next_status = run["execution_status"]
        if next_status not in _ALLOWED_STATUS_TRANSITIONS[previous_status]:
            raise ValueError(f"Invalid run status transition: {previous_status} -> {next_status}")
        payload = canonical_json_bytes(run) + b"\n"
        self._atomic_write(destination, payload)
        return destination

    def read(self, run_id: str) -> dict[str, Any]:
        run_path = self._run_path(run_id)
        with run_path.open(encoding="utf-8") as run_file:
            run = json.load(run_file)
        validate_experiment_run(run)
        return run

    @staticmethod
    def _atomic_write(destination: Path, payload: bytes) -> None:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            prefix=f".{destination.stem}.",
            suffix=".tmp",
            dir=destination.parent,
            delete=False,
        ) as temporary:
            temporary.write(payload)
            temporary_path = Path(temporary.name)
        try:
            os.replace(temporary_path, destination)
        finally:
            if temporary_path.exists():
                temporary_path.unlink()


def utc_timestamp() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


__all__ = [
    "ExperimentRegistry",
    "capture_hardware_metadata",
    "capture_software_metadata",
    "hash_yaml_config",
    "load_yaml_config",
    "sha256_file",
    "sha256_json",
    "utc_timestamp",
    "validate_experiment_run",
]
