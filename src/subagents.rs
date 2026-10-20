//! Sub-agents of a task's agent: the moons of its planet. See PLN-9 plan §4.6.
//! Stub: filled in by the subagents work.

use serde::Serialize;

/// One sub-agent as the snapshot carries it.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Subagent {
    /// Stable within the parent: the file stem or thread id.
    pub id: String,
    /// `claude`, `omp` or `codex`.
    pub kind: String,
    /// The role or agent type: `Explore`, `general-purpose`, a task name.
    pub role: String,
    /// What it was asked to do (short).
    pub title: String,
    pub started_at_ms: u64,
    pub last_at_ms: u64,
    /// `running`, `quiet` or `done`.
    pub state: String,
    /// What it is doing now (last tool call or text), short.
    pub doing: String,
    /// Its result so far / final text (≤ 4000 chars). Empty while running.
    pub result: String,
    /// An honest «нет данных: …» when the source is missing.
    pub note: String,
}
