//! The page's newer endpoints: the event stream, search, models, translation,
//! sub-agent cards, the closing note of a task and the other machines.

use crate::app::{self, Shared};
use crate::board;
use crate::config::now_ms;
use crate::server::{clip, client_is_local, error, same_origin};
use crate::{machines, models, search, subagents, taskmeta, translate};
use axum::extract::{ConnectInfo, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::json;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::time::Duration;
use tokio::sync::broadcast::error::RecvError;

/// `GET /api/events`: the first event is the whole snapshot, then every change.
pub async fn events(State(app): State<Shared>) -> Response {
    // Subscribe first: nothing published between the two steps is lost.
    let mut rx = app.bus.subscribe();
    let first = serde_json::to_string(&*app.snapshot.read().await).unwrap_or_default();
    let app2 = app.clone();
    let stream = async_stream::stream! {
        yield Ok::<_, Infallible>(Event::default().event("state").data(first));
        loop {
            match rx.recv().await {
                Ok(m) => yield Ok(Event::default().event(m.event).data(m.data.clone())),
                Err(RecvError::Lagged(_)) => {
                    // Too slow a client: give it the current state instead of the missed ones.
                    let now = serde_json::to_string(&*app2.snapshot.read().await).unwrap_or_default();
                    yield Ok(Event::default().event("state").data(now));
                }
                Err(RecvError::Closed) => break,
            }
        }
    };
    Sse::new(stream)
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(15)).text("ping"))
        .into_response()
}

#[derive(Deserialize)]
pub struct SearchQuery {
    q: Option<String>,
    limit: Option<usize>,
}

/// `GET /api/search?q=`: the full-text part of the world search (descriptions, old chat, other machines).
pub async fn search_api(State(app): State<Shared>, Query(q): Query<SearchQuery>) -> Response {
    let text = q.q.unwrap_or_default();
    let limit = q.limit.unwrap_or(20).clamp(1, 50);
    if text.trim().is_empty() {
        return Json(json!({"ok": true, "hits": []})).into_response();
    }
    let db = app.db.clone();
    match tokio::task::spawn_blocking(move || search::query(&db, &text, limit)).await {
        Ok(hits) => Json(json!({"ok": true, "hits": hits})).into_response(),
        Err(e) => error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Deserialize)]
pub struct ModelsQuery {
    program: String,
}

/// `GET /api/models?program=`: names for «agent/model» (the board's `models <prog>`), in the background.
pub async fn models_api(State(app): State<Shared>, Query(q): Query<ModelsQuery>) -> Response {
    if !models::valid_program(&q.program) {
        return error(StatusCode::BAD_REQUEST, "unknown program");
    }
    let m = models::get(&app.cfg, &q.program).await;
    Json(json!({"ok": true, "program": q.program, "names": m.names, "note": m.note, "loading": m.loading})).into_response()
}

#[derive(Deserialize)]
pub struct TranslateBody {
    text: String,
    /// `ru` (default) or `en`: the language of the page.
    to: Option<String>,
}

/// `POST /api/translate`: the text in Russian, by a model on this machine.
pub async fn translate_api(
    State(app): State<Shared>,
    headers: HeaderMap,
    Json(body): Json<TranslateBody>,
) -> Response {
    if !same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "cross-origin request refused");
    }
    match translate::translate(&app.cfg, &body.text, body.to.as_deref().filter(|t| *t == "en").unwrap_or("ru")).await {
        Ok(text) => Json(json!({"ok": true, "text": text})).into_response(),
        Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({"ok": false, "error": e}))).into_response(),
    }
}

#[derive(Deserialize)]
pub struct SubagentQuery {
    task: String,
    id: String,
}

/// `GET /api/subagent?task=&id=`: one sub-agent with its whole result. `task=quasar` is the Coordinator's.
pub async fn subagent_api(State(app): State<Shared>, Query(q): Query<SubagentQuery>) -> Response {
    if q.id.len() > 200 {
        return error(StatusCode::BAD_REQUEST, "bad id");
    }
    let snap = app.snapshot.read().await.clone();
    if q.task == "quasar" {
        return match snap.coordinator.subagents.iter().find(|s| s.id == q.id) {
            Some(s) => Json(json!({"ok": true, "subagent": s, "parent": {"kind": "quasar", "app": snap.coordinator.program}})).into_response(),
            None => error(StatusCode::NOT_FOUND, "no such sub-agent"),
        };
    }
    if !board::valid_id(&q.task) || !q.task.contains('/') {
        return error(StatusCode::BAD_REQUEST, "bad task id");
    }
    let Some(t) = snap.tasks.iter().find(|t| t.id == q.task).cloned() else {
        return error(StatusCode::NOT_FOUND, "no such task");
    };
    let id = q.id.clone();
    let found = tokio::task::spawn_blocking(move || {
        let agent_name = format!("sw-{}-{}", t.repo, t.n);
        let query = subagents::Query {
            app: &t.app,
            session: &t.session,
            cwd: &t.worktree,
            agent_name: &agent_name,
            parent_active: matches!(t.status, board::Status::Working | board::Status::Review | board::Status::Plan | board::Status::Waiting)
                && t.exited_at == 0,
            parent_exited_at_ms: t.exited_at,
        };
        (subagents::card(&query, &id, now_ms()), t.app.clone(), t.model.clone())
    })
    .await;
    match found {
        Ok((Some(s), program, model)) => Json(json!({"ok": true, "subagent": s, "parent": {"kind": "task", "app": program, "model": model}})).into_response(),
        Ok((None, _, _)) => error(StatusCode::NOT_FOUND, "the sub-agent is gone"),
        Err(e) => error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Deserialize)]
pub struct ClosingQuery {
    id: String,
}

/// `GET /api/task/closing?id=`: what the agent reported when it finished (the task's `closing.md`).
pub async fn closing_api(State(app): State<Shared>, Query(q): Query<ClosingQuery>) -> Response {
    if !board::valid_id(&q.id) || !q.id.contains('/') {
        return error(StatusCode::BAD_REQUEST, "bad task id");
    }
    let (repo, n) = (board::repo_of(&q.id).to_string(), board::number_of(&q.id));
    let dir = app.cfg.data_dir.clone();
    let r = tokio::task::spawn_blocking(move || taskmeta::read_closing(&dir, &repo, n, 16 * 1024)).await;
    match r {
        Ok(Some(c)) => Json(json!({"ok": true, "text": c.text, "truncated": c.truncated})).into_response(),
        Ok(None) => Json(json!({"ok": true, "text": "", "truncated": false})).into_response(),
        Err(e) => error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Deserialize)]
pub struct AskBody {
    label: String,
}

/// `POST /api/galaxy/ask`: connect to a far galaxy now (a fresh read over SSH).
pub async fn galaxy_ask(State(app): State<Shared>, headers: HeaderMap, Json(body): Json<AskBody>) -> Response {
    if !same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "cross-origin request refused");
    }
    if !machines::valid_label(&body.label) {
        return error(StatusCode::BAD_REQUEST, "bad machine label");
    }
    match ask_galaxy(&app, &body.label).await {
        Ok(()) => Json(json!({"ok": true})).into_response(),
        Err(why) => Json(json!({"ok": false, "why": why})).into_response(),
    }
}

/// Reads a far galaxy afresh and stores the answer; the page hears of it on the event stream.
pub async fn ask_galaxy(app: &Shared, label: &str) -> Result<(), machines::Why> {
    {
        let mut c = app.connecting.lock().await;
        if !c.iter().any(|l| l == label) {
            c.push(label.to_string());
        }
    }
    app::rebuild_extras(app).await;
    app::publish(app).await;
    let result = machines::ask(&app.cfg, label).await;
    app.connecting.lock().await.retain(|l| l != label);
    let reply = match result {
        Ok(g) => {
            if let Ok(json) = serde_json::to_string(&g) {
                app.db.galaxy_put(&g.label, &json, g.ok, "");
            }
            let mut list = app.galaxies.lock().await;
            list.retain(|x| x.label != g.label);
            list.push(g);
            Ok(())
        }
        Err(why) => Err(why),
    };
    app::rebuild_extras(app).await;
    app::publish(app).await;
    reply
}

#[derive(Deserialize)]
pub struct AddGalaxyBody {
    target: String,
    label: Option<String>,
    confirm: Option<bool>,
}

/// `POST /api/galaxy/add`: opens a terminal with `herdr machine add <target> --label <label>` so the human
/// confirms there. Only for someone at this machine.
pub async fn galaxy_add(
    State(_app): State<Shared>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<AddGalaxyBody>,
) -> Response {
    if !same_origin(&headers) {
        return error(StatusCode::FORBIDDEN, "cross-origin request refused");
    }
    if !client_is_local(addr, &headers) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"error": "Машину добавляют только за компьютером с доской", "remote": true})),
        )
            .into_response();
    }
    if body.confirm != Some(true) {
        return error(StatusCode::BAD_REQUEST, "adding a machine needs an explicit confirmation");
    }
    let label = body.label.clone().filter(|l| !l.trim().is_empty()).unwrap_or_else(|| {
        body.target.rsplit('@').next().unwrap_or(&body.target).split(':').next().unwrap_or("").to_string()
    });
    let argv = match machines::machine_add_command(&body.target, &label) {
        Ok(a) => a,
        Err(e) => return error(StatusCode::BAD_REQUEST, e),
    };
    let herdr = std::env::var("HERDR_BIN").ok().filter(|v| !v.is_empty()).unwrap_or_else(|| "herdr".to_string());
    let mut cmd = if cfg!(target_os = "macos") {
        let line = std::iter::once(herdr.clone())
            .chain(argv.iter().skip(1).cloned())
            .collect::<Vec<_>>()
            .join(" ");
        let mut c = tokio::process::Command::new("osascript");
        c.args(["-e", &format!("tell application \"Terminal\" to do script \"{line}\"")]);
        c
    } else {
        let mut c = tokio::process::Command::new(std::env::var("HERDR_PLANNER_TERMINAL").unwrap_or_else(|_| "xdg-terminal-exec".to_string()));
        c.arg(&herdr).args(argv.iter().skip(1));
        c
    };
    match cmd.spawn() {
        Ok(_) => Json(json!({"ok": true, "label": label, "command": format!("herdr {}", argv.iter().skip(1).cloned().collect::<Vec<_>>().join(" "))})).into_response(),
        Err(e) => error(StatusCode::INTERNAL_SERVER_ERROR, clip(format!("не удалось открыть терминал: {e}"))),
    }
}
