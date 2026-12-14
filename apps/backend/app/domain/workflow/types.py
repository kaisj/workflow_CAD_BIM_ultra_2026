"""Shared constants for the workflow engine."""

EXECUTION_STATES = (
    "idle", "ready", "running", "success", "warning",
    "error", "skipped", "waiting_for_user", "cancelled",
)

SECURITY_CLASSES = (
    "read_only", "write", "destructive", "external_file", "script", "native_code",
)

EXECUTION_MODES = ("manual", "auto", "simulation", "batch")

# In simulation mode these classes never execute for real.
SIMULATION_VETOED = frozenset({"write", "destructive", "external_file", "script", "native_code"})

TERMINAL_STATES = frozenset({"success", "warning", "error", "skipped", "cancelled"})
