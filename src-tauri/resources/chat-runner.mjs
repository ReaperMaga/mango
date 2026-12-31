// Built from app/ by `pnpm runner:build`. Do not edit. 96f0efc15f05c6f0f13f63588d5233ba
// Sources: app/agents/claude.ts app/agents/codex.ts app/agents/codexErrors.ts app/agents/context.ts app/agents/mcp.ts app/agents/opencode.ts app/agents/questions.ts app/agents/workdir.ts app/chatRunner/main.ts app/chatRunner/runner.ts app/coordinator/providers.ts app/utils/approvalInspect.ts app/utils/approvalRules.ts app/utils/modelNames.ts app/utils/modelOrder.ts
import { spawn } from "node:child_process";
import { lstatSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
// app/agents/questions.ts
var YES = "Yes";
var NO = "No";
var PLACEHOLDERS = {
	"email": "name@example.com",
	"uri": "https://…",
	"date": "YYYY-MM-DD",
	"date-time": "YYYY-MM-DDTHH:MM"
};
/** Choices as [value, label] pairs from the enum shapes MCP allows; null when `p` is not one. */
function choices(p) {
	const consts = (list) => (Array.isArray(list) ? list : []).filter((o) => typeof o?.const === "string").map((o) => [o.const, typeof o.title === "string" && o.title ? o.title : o.const]);
	if (Array.isArray(p?.enum)) {
		const names = Array.isArray(p.enumNames) ? p.enumNames : [];
		return p.enum.filter((v) => typeof v === "string").map((v, i) => [v, typeof names[i] === "string" && names[i] ? names[i] : v]);
	}
	if (Array.isArray(p?.oneOf)) return consts(p.oneOf);
	if (Array.isArray(p?.anyOf)) return consts(p.anyOf);
	return null;
}
/**
* The questions for a form schema, in `order` when the CLI gives one. Null when a property has a
* shape the card cannot ask for (nested objects, arrays of anything but choices).
*/
function elicitationForm(schema, order) {
	const props = schema && typeof schema.properties === "object" && schema.properties ? schema.properties : {};
	const required = Array.isArray(schema?.required) ? schema.required : [];
	const keys = Array.isArray(order) && order.every((k) => typeof k === "string" && k in props) && order.length === Object.keys(props).length ? order : Object.keys(props);
	const questions = [];
	const readers = [];
	for (const key of keys) {
		const p = props[key] ?? {};
		const base = {
			question: typeof p.title === "string" && p.title ? p.title : key,
			options: [],
			...typeof p.description === "string" && p.description ? { detail: p.description } : {},
			...required.includes(key) ? {} : { optional: true }
		};
		const list = p.type === "array" ? choices(p.items) : choices(p);
		if (list) {
			const label = new Map(list.map(([v, l]) => [v, l]));
			const value = new Map(list.map(([v, l]) => [l, v]));
			const defaults = (Array.isArray(p.default) ? p.default : typeof p.default === "string" ? [p.default] : []).map((v) => label.get(v)).filter(Boolean);
			questions.push({
				...base,
				options: list.map(([, l]) => ({ label: l })),
				...p.type === "array" ? { multiSelect: true } : {},
				...defaults.length ? { preset: defaults } : {}
			});
			readers.push(p.type === "array" ? (a) => a.map((l) => value.get(l)).filter((v) => v !== void 0) : (a) => a[0] === void 0 ? void 0 : value.get(a[0]));
		} else if (p.type === "boolean") {
			questions.push({
				...base,
				options: [{ label: YES }, { label: NO }],
				...typeof p.default === "boolean" ? { preset: [p.default ? YES : NO] } : {}
			});
			readers.push((a) => a[0] === void 0 ? void 0 : a[0] === YES);
		} else if (p.type === "number" || p.type === "integer") {
			questions.push({
				...base,
				freeText: true,
				format: p.type,
				...typeof p.default === "number" ? { preset: [String(p.default)] } : {}
			});
			readers.push((a) => a[0] === void 0 || a[0] === "" ? void 0 : Number(a[0]));
		} else if (p.type === "string") {
			const placeholder = PLACEHOLDERS[String(p.format)];
			questions.push({
				...base,
				freeText: true,
				...placeholder ? { placeholder } : {},
				...typeof p.default === "string" && p.default ? { preset: [p.default] } : {}
			});
			readers.push((a) => a[0]);
		} else return null;
	}
	return {
		questions,
		content(answers) {
			const out = {};
			keys.forEach((key, i) => {
				const v = readers[i](answers[i] ?? []);
				if (v !== void 0 && !(Array.isArray(v) && !v.length && questions[i].optional)) out[key] = v;
			});
			return out;
		}
	};
}
/** A URL-mode elicitation: the server wants the user to finish something in the browser. */
function elicitationLink(url) {
	return {
		question: `Open this link and finish there, then come back: ${url}`,
		options: [{
			label: "Done",
			description: "I finished in the browser"
		}]
	};
}
/** A tool timeout Mango sets, in whole seconds (at least one); undefined when none is set. */
var timeoutOf = (s) => s.transport === "http" && s.timeoutSec && s.timeoutSec > 0 ? Math.ceil(s.timeoutSec) : void 0;
/** The environment variable that carries the `n`th secret of a run. */
var secretVar = (n) => `MANGO_MCP_SECRET_${n}`;
/**
* `--mcp-config` with every server (Claude Code adds them to its own for the session), and
* `--allowedTools` for the browser tools that only read the page. A secret is written as
* `${MANGO_MCP_SECRET_n}`, which Claude Code expands from its environment when it starts the server.
*/
function claudeMcp(servers, browser) {
	const env = {};
	let n = 0;
	const hide = (values) => Object.fromEntries(Object.entries(values).map(([k, v]) => {
		if (!v) return [k, v];
		const name = secretVar(++n);
		env[name] = v;
		return [k, `\${${name}}`];
	}));
	const config = {};
	if (browser) config[browser.name] = {
		type: "http",
		url: browser.url
	};
	for (const s of servers) {
		if (browser && s.name === browser.name) continue;
		config[s.name] = s.transport === "stdio" ? {
			type: "stdio",
			command: s.command,
			args: s.args,
			...Object.keys(s.env).length ? { env: hide(s.env) } : {}
		} : {
			type: "http",
			url: s.url,
			...Object.keys(s.headers).length ? { headers: hide(s.headers) } : {},
			...timeoutOf(s) ? { timeout: timeoutOf(s) * 1e3 } : {}
		};
	}
	if (!Object.keys(config).length) return {
		args: [],
		env
	};
	const args = ["--mcp-config", JSON.stringify({ mcpServers: config })];
	const readOnly = [...(browser?.readOnlyTools ?? []).map((t) => `mcp__${browser.name}__${t}`), ...servers.flatMap((s) => config[s.name] && (!browser || s.name !== browser.name) ? (s.readOnlyTools ?? []).map((t) => `mcp__${s.name}__${t}`) : [])];
	if (readOnly.length) args.push("--allowedTools", readOnly.join(","));
	return {
		args,
		env
	};
}
/** A TOML basic string. JSON's escapes are TOML's, but JSON leaves DEL raw, which TOML refuses. */
function tomlString(s) {
	return `"${s.replace(/["\\\u0000-\u001f\u007f]/g, (c) => c === "\"" || c === "\\" ? `\\${c}` : `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)}"`;
}
var tomlArray = (items) => `[${items.map(tomlString).join(", ")}]`;
/** An inline table of already-written values. Keys are quoted unless `bare` (Mango's own field names). */
var tomlTable = (entries, bare = false) => `{ ${entries.map(([k, v]) => `${bare ? k : tomlString(k)} = ${v}`).join(", ")} }`;
var tomlStrings = (values) => tomlTable(Object.entries(values).map(([k, v]) => [k, tomlString(v)]));
/**
* Variables that change how the CLI itself (or anything it starts) runs. Forwarding one by its own
* name would set it for Codex too, so a server's value for one of these goes inline instead.
*/
var SHAPES_THE_CLI = /^(PATH|HOME|USER|USERNAME|LOGNAME|SHELL|PWD|TERM|TMPDIR|TEMP|TMP|LANG|LANGUAGE|SYSTEMROOT|COMSPEC|PATHEXT|APPDATA|LOCALAPPDATA|USERPROFILE|(HTTPS?|ALL|NO)_PROXY|(LC|LD|DYLD|NODE|NPM|CODEX|OPENAI|RUST|SSL|MANGO)_\w*)$/i;
/**
* `-c` overrides (before the subcommand) that register each server for this process. A user server
* is set as one whole table, so it replaces a same-named one from config.toml instead of merging
* into it (a `command` from there next to our `url` would be an invalid server).
*
* Secrets: a header's value goes through `env_http_headers` (header -> variable name). A command's
* variable is forwarded by its own name with `env_vars`, its value set in the CLI's environment. It
* goes inline instead when another server of the run needs the same name with another value, or
* when the name would change how Codex itself runs (PATH, HOME, NODE_OPTIONS, …).
*/
function codexMcp(servers, browser) {
	const env = {};
	const args = [];
	let n = 0;
	if (browser) args.push("-c", `mcp_servers.${browser.name}.url=${tomlString(browser.url)}`);
	for (const s of servers) {
		if (browser && s.name === browser.name) continue;
		const fields = [];
		if (s.transport === "stdio") {
			fields.push(["command", tomlString(s.command)], ["args", tomlArray(s.args)]);
			const forwarded = [];
			const inline = {};
			for (const [k, v] of Object.entries(s.env)) if (v && !SHAPES_THE_CLI.test(k) && (env[k] === void 0 || env[k] === v)) {
				env[k] = v;
				forwarded.push(k);
			} else inline[k] = v;
			if (forwarded.length) fields.push(["env_vars", tomlArray(forwarded)]);
			if (Object.keys(inline).length) fields.push(["env", tomlStrings(inline)]);
		} else {
			fields.push(["url", tomlString(s.url)]);
			const fromEnv = {};
			const plain = {};
			for (const [k, v] of Object.entries(s.headers)) {
				if (!v) {
					plain[k] = v;
					continue;
				}
				const name = secretVar(++n);
				env[name] = v;
				fromEnv[k] = name;
			}
			if (Object.keys(fromEnv).length) fields.push(["env_http_headers", tomlStrings(fromEnv)]);
			if (Object.keys(plain).length) fields.push(["http_headers", tomlStrings(plain)]);
			if (timeoutOf(s)) fields.push(["tool_timeout_sec", String(timeoutOf(s))]);
		}
		args.push("-c", `mcp_servers.${s.name}=${tomlTable(fields, true)}`);
	}
	return {
		args,
		env
	};
}
/**
* `mcpServers` for `session/new` / `session/resume` of `opencode acp`: the browser server and the
* user's. They are added to OpenCode's own for that session only; nothing is written to its config.
* Env values and headers are secrets, and here they travel in the JSON-RPC message on the process's
* stdin, which only that process reads: never on the command line, and the adapter logs none of it.
* (OpenCode's http transport is a plain HTTP server; the old SSE one is not used.)
*/
function opencodeMcp(servers, browser) {
	const out = [];
	const pairs = (values) => Object.entries(values).map(([name, value]) => ({
		name,
		value
	}));
	if (browser) out.push({
		type: "http",
		name: browser.name,
		url: browser.url,
		headers: []
	});
	for (const s of servers) {
		if (browser && s.name === browser.name) continue;
		out.push(s.transport === "stdio" ? {
			name: s.name,
			command: s.command,
			args: s.args,
			env: pairs(s.env)
		} : {
			type: "http",
			name: s.name,
			url: s.url,
			headers: pairs(s.headers)
		});
	}
	return out;
}
// app/agents/context.ts
/**
* How full a conversation's context window is, read from what each CLI reports. Plain
* TypeScript, no dependencies: the adapters, the runner, the UI and the phone app share it.
*/
var num = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
/**
* Claude Code's answer to the `get_context_usage` control request (what `/context` shows):
* the total, the model's window, where it compacts by itself, and what fills it. Null when
* the answer has no usable total.
*/
function claudeContext(r) {
	const used = num(r?.totalTokens);
	const max = num(r?.maxTokens);
	if (used === null || !max) return null;
	const parts = [];
	for (const c of Array.isArray(r.categories) ? r.categories : []) {
		const tokens = num(c?.tokens);
		if (tokens === null || c.isDeferred || c.kind === "deferred" || typeof c.name !== "string") continue;
		const kind = c.kind === "free" ? "free" : c.kind === "buffer" ? "buffer" : "used";
		if (kind === "used" && !tokens) continue;
		parts.push({
			id: typeof c.id === "string" && c.id ? c.id : c.name,
			label: c.name,
			tokens,
			kind
		});
	}
	const compactAt = r.isAutoCompactEnabled === false ? null : num(r.autoCompactThreshold);
	return {
		used,
		max,
		...compactAt ? { compactAt } : {},
		...parts.length ? { parts } : {},
		...typeof r.model === "string" && r.model ? { model: r.model } : {},
		at: Date.now()
	};
}
/**
* The prompt size of one Claude request (`message_start`'s `usage`): every input token,
* cached or not, is in the window. Null when the message carries none.
*/
function claudeRequestTokens(usage) {
	const parts = [
		usage?.input_tokens,
		usage?.cache_creation_input_tokens,
		usage?.cache_read_input_tokens
	].map(num);
	if (parts.every((p) => p === null)) return null;
	return parts.reduce((sum, p) => sum + (p ?? 0), 0);
}
/**
* Codex's `thread/tokenUsage/updated`: `last` is the newest request, which holds the whole
* conversation as the model saw it; `modelContextWindow` its window (null when Codex does not know).
*/
function codexContext(tokenUsage) {
	const used = num(tokenUsage?.last?.totalTokens);
	if (used === null) return null;
	return {
		used,
		max: num(tokenUsage?.modelContextWindow) ?? 0,
		at: Date.now()
	};
}
/**
* A Claude Code `result` message's usage added to what the run used before. `total_cost_usd` is
* the CLI's own running total, so it replaces the cost rather than adding to it.
*/
function addClaudeUsage(prev, result) {
	const u = result?.usage;
	const input = [
		u?.input_tokens,
		u?.cache_creation_input_tokens,
		u?.cache_read_input_tokens
	].reduce((s, v) => s + (num(v) ?? 0), 0);
	const output = num(u?.output_tokens) ?? 0;
	const cost = typeof result?.total_cost_usd === "number" && result.total_cost_usd >= 0 ? result.total_cost_usd : void 0;
	if (!input && !output && cost === void 0) return prev;
	const costUsd = cost ?? prev?.costUsd;
	return {
		input: (prev?.input ?? 0) + input,
		output: (prev?.output ?? 0) + output,
		...costUsd !== void 0 ? { costUsd } : {}
	};
}
/**
* How long a Claude request's prompt stays cached, from its `usage`: an hour on subscriptions, five minutes
* otherwise. Undefined for a request that added nothing to the cache: it carries no time of its own.
*/
function claudeCacheTtl(usage) {
	const c = usage?.cache_creation;
	if (c?.ephemeral_1h_input_tokens > 0) return 36e5;
	if (c?.ephemeral_5m_input_tokens > 0) return 3e5;
}
/**
* Codex reports the conversation's running totals. What this run used is the growth since just
* before its first request: `total - last` of the first reading is the total from before it.
* `base` carries that starting point between readings.
*/
function codexTurnUsage(tokenUsage, base) {
	const total = tokenUsage?.total;
	const last = tokenUsage?.last;
	const tin = num(total?.inputTokens);
	const tout = num(total?.outputTokens);
	if (tin === null || tout === null) return null;
	const start = base ?? {
		input: Math.max(0, tin - (num(last?.inputTokens) ?? 0)),
		output: Math.max(0, tout - (num(last?.outputTokens) ?? 0))
	};
	return {
		usage: {
			input: Math.max(0, tin - start.input),
			output: Math.max(0, tout - start.output)
		},
		base: start
	};
}
// app/agents/workdir.ts
/**
* The folder a Claude Code session works in, told apart from a folder its shell only moved to.
* Plain TypeScript (the adapters and the phone app use it): no Vue, Pinia or Tauri.
*
* Claude Code's system/init `cwd` is the session's folder: a worktree it entered (EnterWorktree)
* and did not leave. It also follows the Bash tool's `cd` inside that folder, so a `cd Assets/Scripts`
* would read as a move into a worktree named Scripts. A worktree is either one of Claude Code's own
* (`<repo>/.claude/worktrees/<name>`) or a folder outside the one the session was started in.
*/
/** A path to compare: no trailing separator; a Windows path also in one case and with one kind of separator. */
var comparable = (p) => {
	const t = p.replace(/(?<=.)[\\/]+$/, "");
	return /^[a-z]:/i.test(t) ? t.replace(/\//g, "\\").toLowerCase() : t;
};
/**
* Whether `cwd` is another folder than `spawned`, not just another spelling of it
* (a trailing separator, a Windows drive letter's case, or macOS's /private/tmp for /tmp).
*/
function movedFrom(spawned, cwd) {
	const a = comparable(spawned);
	const b = comparable(cwd);
	return a !== b && b !== `/private${a}`;
}
/** `path` is `base` or inside it (macOS may report /tmp as /private/tmp). */
function isWithin(base, path) {
	const b = comparable(path);
	return [comparable(base), `/private${comparable(base)}`].some((a) => {
		const sep = /^[a-z]:/i.test(a) ? "\\" : "/";
		return b === a || b.startsWith(a.endsWith(sep) ? a : a + sep);
	});
}
var CLAUDE_TREE = /^(.*)[\\/]\.claude[\\/]worktrees[\\/]([^\\/]+)(?:[\\/]|$)/;
/** The Claude Code worktree (`<repo>/.claude/worktrees/<name>`) `path` is in, spelled as in `path`; the innermost one. */
function claudeWorktreeOf(path) {
	const m = CLAUDE_TREE.exec(path);
	if (!m) return null;
	const repo = m[1] || path.slice(0, 1);
	const at = m[0].length - (/[\\/]$/.test(m[0]) ? 1 : 0);
	return {
		root: path.slice(0, at),
		repo
	};
}
/**
* Where a resumed session goes on, from the `cwd` its system/init reports: a folder other than
* `spawned`, or null when it is still there (a `cd` inside it included).
*/
function resumedFolder(spawned, cwd) {
	const tree = claudeWorktreeOf(cwd)?.root;
	let folder = cwd;
	if (tree) folder = tree;
	else if (isWithin(spawned, cwd)) folder = spawned;
	else {
		const repo = claudeWorktreeOf(spawned)?.repo;
		if (repo && isWithin(repo, cwd)) folder = repo;
	}
	return movedFrom(spawned, folder) ? folder : null;
}
// app/utils/modelNames.ts
/**
* A model's title from a raw id, for the few places one reaches the picker unnamed (a chat whose model
* the CLI no longer lists, the built-in fallback list): `claude-opus-4-1-20250805` reads "Opus 4.1",
* `claude-3-5-sonnet-latest` "Sonnet 3.5", `claude-sonnet-4-5[1m]` "Sonnet 4.5 (1M context)".
* Anything that is not a `claude-…` id is returned as it is. Plain TypeScript (tests run in Node).
*/
function modelTitle(name) {
	const raw = name.trim();
	const m = /^claude-([a-z0-9-]+?)(\[1m\])?$/i.exec(raw);
	if (!m) return name;
	const words = [];
	const version = [];
	for (const part of m[1].split("-")) {
		if (/^\d{8}$/.test(part) || part === "latest") continue;
		if (/^\d{1,2}$/.test(part)) version.push(part);
		else if (/^[a-z]+$/i.test(part)) words.push(part[0].toUpperCase() + part.slice(1).toLowerCase());
		else return name;
	}
	if (!words.length) return name;
	return [
		words.join(" "),
		version.join("."),
		m[2] ? "(1M context)" : ""
	].filter(Boolean).join(" ");
}
/** Names a plain capital letter gets wrong. */
var BRANDS = {
	glm: "GLM",
	gpt: "GPT",
	deepseek: "DeepSeek",
	minimax: "MiniMax",
	mimo: "MiMo",
	longcat: "LongCat",
	subq: "SubQ",
	vl: "VL",
	oss: "OSS"
};
/**
* A readable name for a raw id such as OpenCode's `provider/model`: `opencode-go/kimi-k3.1-pro` reads "Kimi K3.1 Pro",
* `opencode-go/claude-haiku-5-5` "Claude Haiku 5.5". What stands before the last slash is said elsewhere
* (utils/modelGroups.ts), and the id itself stays in the tooltip.
*/
function readableModel(id) {
	const raw = id.slice(id.lastIndexOf("/") + 1).trim();
	if (!raw) return id;
	const claude = modelTitle(raw);
	if (claude !== raw) return `Claude ${claude}`;
	return raw.split(/[-_:]+/).filter(Boolean).map((word) => BRANDS[word.toLowerCase()] ?? (/^hy\d/i.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1))).join(" ");
}
// app/utils/modelOrder.ts
/**
* The order of model lists: the newest first. A CLI that says when its models came out is taken at its word;
* elsewhere the version in a model's name decides.
*
* Plain TypeScript: the adapters use it, so it runs in Node, in the app and on the phone.
*/
/** Compares versions number by number: 5.10 is above 5.9, and 5.1 above 5. Positive when `a` is the higher one. */
function compareVersions(a, b) {
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		const d = (a[i] ?? -1) - (b[i] ?? -1);
		if (d) return d;
	}
	return 0;
}
/**
* The version in a model's id, else in its label: `gpt-6.1-sol` is 6.1, `claude-haiku-4-5-20251001` is 4.5 and `opus`,
* shown as "Opus 5.6", is 5.6. A date, a size (`120b`) or a context window (`1m`) is none.
*/
function versionOf({ id, label }) {
	for (const text of [modelTitle(id), label]) {
		const m = /(?<!\d|\d\.)\d{1,2}(?:\.\d{1,2})*(?!\d|[bm]\b)/i.exec(text);
		if (m) return m[0].split(".").map(Number);
	}
	return null;
}
/** The highest version first. Equal ones, and those without a version (last), keep their order. */
function byVersion(a, b) {
	return compareVersions(versionOf(b) ?? [], versionOf(a) ?? []);
}
/** A name in its words and its numbers, however they are joined: "GLM-5.3-Flash" and "GLM 5.3 Flash" are the same. */
var parts = (name) => name.toLowerCase().replace(/[\s_-]+/g, " ").match(/\d+(?:\.\d+)*|\D+/g) ?? [];
/** Families by the alphabet, the highest version of each first: GLM 5.4, GLM 5.3, GLM 5.3 Flash, Kimi K3.1. */
function byFamily(a, b) {
	const x = parts(a);
	const y = parts(b);
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const p = x[i];
		const q = y[i];
		if (p === void 0 || q === void 0) return p === void 0 ? -1 : 1;
		const d = /^\d/.test(p) && /^\d/.test(q) ? compareVersions(q.split(".").map(Number), p.split(".").map(Number)) : p.localeCompare(q, "en");
		if (d) return d;
	}
	return 0;
}
var day = (released) => released ? Math.floor(released / 864e5) : 0;
/** The latest release first (ms), those of one day by family. Models without a date come after those with one. */
function byRelease(a, b) {
	return day(b.released) - day(a.released) || byFamily(a.label, b.label);
}
// app/agents/claude.ts
/**
* Claude Code adapter.
*
* Protocol: `claude -p` with stream-json on both stdin and stdout, the same
* wire format the Agent SDK uses. A process takes one turn after another while the
* run's `keeper` holds it in between; a new one (a chat's first turn, changed settings,
* no keeper) carries the conversation on with `--resume <session id>`.
*
*   stdin   {"type":"user","message":{…}}                        the prompt (image blocks, then text)
*           {"type":"control_response",…}                        answers to permission requests
*           {"type":"control_request","request":{"subtype":"interrupt"}}
*   stdout  system/init, stream_event (partial deltas), assistant, user (tool results),
*           control_request (can_use_tool), result
*
* Sub-agents (the Agent tool): their messages come with `parent_tool_use_id` set to the call
* that started them (text and thinking too, since `initialize` asks for `forwardSubagentText`).
* They are emitted with `agent` set, and the app gives each sub-agent a chat of its own.
*
* Background tasks (a command with `run_in_background`, a command that outlived its timeout, a
* sub-agent nobody waits for) are reported as system/task_started, task_updated, task_progress
* and task_notification. Claude Code answers each finished task by itself, with a turn of its
* own, so the run stays open after `result` until no background task is left.
*
* Worktrees: the EnterWorktree tool moves the session into a git worktree (its result's
* `tool_use_result` carries `worktreePath` and `worktreeBranch`), ExitWorktree moves it back.
* Either is reported as a `workdir` event. Claude Code relocates the session's transcript to the
* new folder's project, yet `--resume` still finds it from the old one and restores the
* session's folder: the `cwd` of system/init then differs from the one we spawned in, which is
* reported as `workdir` too. That `cwd` also follows the Bash tool's `cd`, so only a worktree
* counts (`resumedFolder` in workdir.ts), never a plain folder of the project.
*
* Permission modes: plan → plan, ask → default, edits → acceptEdits,
* auto → bypassPermissions. With `--permission-prompt-tool stdio` the CLI asks
* us before any tool call its mode does not already allow.
*/
var MODES = {
	plan: "plan",
	ask: "default",
	edits: "acceptEdits",
	auto: "bypassPermissions"
};
var MAX_OUTPUT = 2e4;
var rel = (path, cwd) => {
	const p = typeof path === "string" ? path : "";
	const base = cwd.replace(/[\\/]+$/, "");
	if (p.startsWith(`${base}/`) || p.startsWith(`${base}\\`)) return p.slice(base.length + 1);
	return p;
};
var lines = (s) => typeof s === "string" && s.length ? s.replace(/\n$/, "").split("\n") : [];
function editDiff(oldText, newText) {
	return [...lines(oldText).map((text) => ({
		kind: "del",
		text
	})), ...lines(newText).map((text) => ({
		kind: "add",
		text
	}))];
}
var counts = (diff) => {
	return `+${diff.filter((l) => l.kind === "add").length} −${diff.filter((l) => l.kind === "del").length}`;
};
/** What one of Mango's browser tools does, for its row: `navigate http://localhost:3000`. */
function browserTarget$1(tool, input) {
	let i = input ?? {};
	if (typeof i === "string") try {
		i = JSON.parse(i) ?? {};
	} catch {
		i = {};
	}
	const s = (v) => typeof v === "string" ? v : "";
	const what = typeof i.ref === "number" ? `[${i.ref}]` : s(i.selector);
	switch (tool) {
		case "navigate": return `navigate ${s(i.url)}`.trim();
		case "snapshot": return "read the page";
		case "click": return `click ${what}`.trim();
		case "type": return `type ${JSON.stringify(s(i.text))}${what ? ` into ${what}` : ""}${i.submit ? " and submit" : ""}`;
		case "press_key": return `press ${s(i.key)}`.trim();
		case "scroll": return `scroll ${s(i.direction)}`.trim();
		case "evaluate": {
			const x = s(i.script).replace(/\s+/g, " ");
			return `evaluate ${x.length > 80 ? `${x.slice(0, 79)}…` : x}`.trim();
		}
		case "console_logs": return "read the console";
		case "screenshot": return "take a screenshot";
		case "go": return s(i.action) || "go";
		default: return tool.replace(/_/g, " ");
	}
}
/** How a Claude Code tool call is shown: which row, which target, and a diff when the input implies one. */
function describeTool(name, input, cwd) {
	const i = input ?? {};
	switch (name) {
		case "Read": return {
			tool: "read",
			target: rel(i.file_path, cwd)
		};
		case "Write": {
			const diff = lines(i.content).slice(0, 400).map((text) => ({
				kind: "add",
				text
			}));
			return {
				tool: "write",
				target: rel(i.file_path, cwd),
				summary: i.content != null ? `+${lines(i.content).length}` : void 0,
				diff
			};
		}
		case "Edit": {
			const diff = editDiff(i.old_string, i.new_string);
			return {
				tool: "edit",
				target: rel(i.file_path, cwd),
				summary: diff.length ? counts(diff) : void 0,
				diff
			};
		}
		case "MultiEdit": {
			const diff = [];
			for (const e of Array.isArray(i.edits) ? i.edits : []) {
				if (diff.length) diff.push({
					kind: "hunk",
					text: ""
				});
				diff.push(...editDiff(e.old_string, e.new_string));
			}
			return {
				tool: "edit",
				target: rel(i.file_path, cwd),
				summary: diff.length ? counts(diff) : void 0,
				diff
			};
		}
		case "NotebookEdit": return {
			tool: "edit",
			target: rel(i.notebook_path, cwd)
		};
		case "Bash": {
			const description = typeof i.description === "string" ? i.description.trim().replace(/\s+/g, " ") : "";
			return {
				tool: "bash",
				target: String(i.command ?? ""),
				...description ? { description } : {},
				...i.run_in_background === true ? { background: true } : {}
			};
		}
		case "BashOutput": return {
			tool: "bash",
			label: "Checked",
			target: `output of ${i.bash_id ?? "background command"}`
		};
		case "KillShell": return {
			tool: "bash",
			label: "Stopped",
			target: String(i.shell_id ?? "background command")
		};
		case "Grep": return {
			tool: "search",
			target: [
				i.pattern,
				i.path ? `in ${rel(i.path, cwd)}` : "",
				i.glob ?? ""
			].filter(Boolean).join(" ")
		};
		case "Glob": return {
			tool: "search",
			label: "Listed",
			target: String(i.pattern ?? "")
		};
		case "LS": return {
			tool: "search",
			label: "Listed",
			target: rel(i.path, cwd)
		};
		case "WebFetch": return {
			tool: "web",
			target: String(i.url ?? "")
		};
		case "WebSearch": return {
			tool: "web",
			label: "Searched the web for",
			target: String(i.query ?? "")
		};
		case "Task":
		case "Agent": return {
			tool: "other",
			label: "Delegated",
			target: String(i.description ?? i.subagent_type ?? "a sub-task")
		};
		case "TodoWrite": {
			const todos = Array.isArray(i.todos) ? i.todos : [];
			const current = todos.find((t) => t.status === "in_progress") ?? todos.find((t) => t.status === "pending");
			const done = todos.filter((t) => t.status === "completed").length;
			return {
				tool: "other",
				label: "Updated plan",
				target: current?.content ?? `${todos.length} steps`,
				summary: todos.length ? `${done}/${todos.length}` : void 0
			};
		}
		case "AskUserQuestion": return {
			tool: "other",
			label: "Asked",
			target: parseQuestions(i).map((q) => q.header || q.question).join(", ") || "a question"
		};
		case "ExitPlanMode": return {
			tool: "other",
			label: "Proposed",
			target: "a plan"
		};
		case "Skill": return {
			tool: "other",
			label: "Used skill",
			target: String(i.skill ?? i.command ?? "")
		};
		default: {
			const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
			if (mcp?.[1] === "mango-browser") return {
				tool: "web",
				label: "Browser",
				target: browserTarget$1(mcp[2], i)
			};
			const first = Object.values(i).find((v) => typeof v === "string");
			return {
				tool: "other",
				label: "Used",
				target: mcp ? `${mcp[1]} · ${mcp[2]}` : name,
				summary: first && first.length < 60 ? first : void 0
			};
		}
	}
}
/** AskUserQuestion's input as questions to show; anything malformed is left out. */
function parseQuestions(input) {
	return (Array.isArray(input?.questions) ? input.questions : []).flatMap((q) => {
		const question = typeof q?.question === "string" ? q.question.trim() : "";
		const options = (Array.isArray(q?.options) ? q.options : []).map((o) => ({
			label: typeof o?.label === "string" ? o.label : "",
			description: typeof o?.description === "string" ? o.description : void 0
		})).filter((o) => o.label);
		if (!question || !options.length) return [];
		return [{
			question,
			header: typeof q.header === "string" && q.header ? q.header : void 0,
			options,
			multiSelect: q.multiSelect === true,
			freeText: true
		}];
	});
}
function resultText(content) {
	if (typeof content === "string") return content;
	if (Array.isArray(content)) return content.map((c) => c?.type === "text" ? c.text : c?.type === "image" ? "[image]" : "").filter(Boolean).join("\n");
	return "";
}
/**
* Image blocks in a tool result: screenshots from MCP tools, image files Read, and the like. Most come
* as the API's blocks (`source.data`); a plugin's tool may hand back MCP's own (`data`, `mimeType`).
*/
function resultImages(content) {
	if (!Array.isArray(content)) return [];
	return content.flatMap((c) => {
		if (c?.type !== "image") return [];
		if (c.source?.type === "base64" && typeof c.source.data === "string") return [{
			mime: String(c.source.media_type ?? "image/png"),
			data: c.source.data
		}];
		if (typeof c.data === "string" && typeof c.mimeType === "string" && c.mimeType.startsWith("image/")) return [{
			mime: c.mimeType,
			data: c.data
		}];
		return [];
	});
}
var clip = (s) => s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n… output truncated` : s;
var isAgentTool = (name) => name === "Agent" || name === "Task";
/**
* A sub-agent's report, from the structured result: its own words, without the frame Claude Code
* wraps around them for the model (the hand-back note, the tools-used tag, the usage block).
*/
function agentReport(extra) {
	return (Array.isArray(extra?.content) ? extra.content : []).map((c) => c?.type === "text" && typeof c.text === "string" ? c.text : "").join("\n").replace(/<tools-used-before-summary>[\s\S]*?<\/tools-used-before-summary>\s*/g, "").trim() || void 0;
}
/** Claude Code's task types → what Mango shows. */
function taskKind(type) {
	const t = String(type ?? "");
	if (/bash|shell/.test(t)) return "command";
	if (/agent|teammate/.test(t)) return "agent";
	return "other";
}
/** A task's end state (`task_notification` status, or `task_updated` patch status), null while it runs. */
function taskEnd(status) {
	switch (status) {
		case "completed": return "done";
		case "failed": return "error";
		case "killed":
		case "stopped":
		case "cancelled": return "stopped";
		default: return null;
	}
}
/** How long the run waits for Claude Code to answer a background task that finished after it answered. */
var RESUME_GRACE_MS = 5e3;
/** Claude Code's structured patch (Edit/Write results) → diff lines with real context. */
function patchDiff(patch) {
	if (!Array.isArray(patch) || !patch.length) return void 0;
	const out = [];
	for (const hunk of patch) {
		out.push({
			kind: "hunk",
			text: `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`
		});
		for (const l of Array.isArray(hunk.lines) ? hunk.lines : []) {
			const s = String(l);
			out.push({
				kind: s[0] === "+" ? "add" : s[0] === "-" ? "del" : "ctx",
				text: s.slice(1)
			});
		}
	}
	return out;
}
/** `provider`: the name of the provider Claude Code ran against, whose key and balance the errors are about. */
function friendlyError(raw, provider) {
	const s = raw.trim();
	if (provider) {
		const first = s.split("\n")[0];
		if (/\/login|not logged in|invalid api key|authentication_error|oauth token|unauthori[sz]ed|\b401\b|invalid.{0,20}(key|token)/i.test(s)) return `${provider} did not accept the key. Check it in Settings > Agents.`;
		if (/insufficient.{0,10}balance|\b402\b|payment required|arrears/i.test(s)) return `${provider} says the balance is used up: top it up, then send again. ${first}`;
		if (/usage limit|rate limit|limit reached|quota|\b429\b/i.test(s)) return `${provider} hit a usage limit. ${first}`;
	}
	if (/\/login|not logged in|invalid api key|authentication_error|oauth token/i.test(s)) return "Claude Code is not signed in. Open Settings > Agents and sign in.";
	if (/usage limit|rate limit|limit reached/i.test(s)) return `Claude Code hit a usage limit. ${s.split("\n")[0]}`;
	if (/no conversation found/i.test(s)) return "The earlier conversation could not be resumed. Send the message again to start a fresh one.";
	return s.split("\n").slice(0, 3).join(" ") || "Claude Code stopped unexpectedly.";
}
/** The host of a URL, or '' when it has none. */
var hostIn = (url) => {
	try {
		return new URL(String(url ?? "")).hostname;
	} catch {
		return "";
	}
};
function approvalFor(toolName, input, cwd) {
	const i = input ?? {};
	switch (toolName) {
		case "Bash": return {
			title: "Claude Code wants to run a command",
			command: String(i.command ?? ""),
			reason: String(i.description ?? ""),
			ask: {
				kind: "command",
				command: String(i.command ?? "")
			}
		};
		case "Write": return {
			title: "Claude Code wants to create a file",
			command: rel(i.file_path, cwd),
			reason: "",
			ask: {
				kind: "write",
				files: [{
					path: String(i.file_path ?? ""),
					create: true
				}]
			}
		};
		case "Edit":
		case "MultiEdit":
		case "NotebookEdit": {
			const path = String(i.file_path ?? i.notebook_path ?? "");
			return {
				title: "Claude Code wants to edit a file",
				command: rel(path, cwd),
				reason: "",
				ask: {
					kind: "write",
					files: [{
						path,
						create: false
					}]
				}
			};
		}
		case "Read": return {
			title: "Claude Code wants to read a file outside the project",
			command: rel(i.file_path, cwd),
			reason: "",
			ask: {
				kind: "read",
				paths: [String(i.file_path ?? "")]
			}
		};
		case "Grep":
		case "Glob":
		case "LS": return {
			title: "Claude Code wants to search outside the project",
			command: [i.pattern, rel(i.path, cwd)].filter(Boolean).join(" in "),
			reason: "",
			ask: {
				kind: "read",
				paths: [String(i.path ?? "")]
			}
		};
		case "WebFetch": return {
			title: "Claude Code wants to fetch a page",
			command: String(i.url ?? ""),
			reason: "",
			ask: {
				kind: "fetch",
				host: hostIn(i.url),
				url: String(i.url ?? "")
			}
		};
		case "WebSearch": return {
			title: "Claude Code wants to search the web",
			command: String(i.query ?? ""),
			reason: "",
			ask: {
				kind: "search",
				query: String(i.query ?? "")
			}
		};
		case "ExitPlanMode": return {
			title: "Claude Code has a plan and wants to start",
			command: String(i.plan ?? ""),
			reason: "Allow to let it carry out the plan.",
			ask: { kind: "plan" }
		};
		default: {
			const d = describeTool(toolName, i, cwd);
			const mcp = /^mcp__(.+?)__(.+)$/.exec(toolName);
			const ask = mcp ? {
				kind: "mcp",
				server: mcp[1],
				tool: mcp[2]
			} : { kind: "other" };
			if (d.label === "Browser") return {
				title: "Claude Code wants to use the browser",
				command: d.target || toolName,
				reason: "",
				ask
			};
			return {
				title: `Claude Code wants to use ${d.target || toolName}`,
				command: JSON.stringify(i, null, 2).slice(0, 1200),
				reason: "",
				ask
			};
		}
	}
}
/** A message that is a slash command (`/compact`, `/review 12`, a skill): the CLI runs it itself. */
var isSlash = (prompt) => /^\/[\w.:-]+(\s|$)/.test(prompt.trim());
/** Replaces the conversation with a summary. */
var isCompact = (prompt) => /^\/compact(\s|$)/.test(prompt.trim());
/** The prompt as message content: attached images first, then the text (an empty text block is refused). */
function userContent(options) {
	const content = (options.images ?? []).map((img) => ({
		type: "image",
		source: {
			type: "base64",
			media_type: img.mime,
			data: img.data
		}
	}));
	if (options.prompt.trim() || !content.length) content.push({
		type: "text",
		text: options.prompt
	});
	return content;
}
/** What a request failed on that has nothing to do with the process: the next one may well go through. */
var PASSING_ERRORS = /* @__PURE__ */ new Set([
	"server_error",
	"overloaded",
	"rate_limit"
]);
/** A command that changes the session's own settings: it must not reach further than its turn. */
var changesSession = (prompt) => isSlash(prompt) && HIDDEN_COMMANDS.has(prompt.trim().slice(1).split(/\s/)[0]);
/** An output line that belongs to a turn: a process between turns that prints one started it by itself. */
function startsTurn(line) {
	let m;
	try {
		m = JSON.parse(line);
	} catch {
		return false;
	}
	return [
		"assistant",
		"user",
		"stream_event",
		"control_request",
		"result"
	].includes(m?.type) || m?.type === "system" && m.subtype === "init";
}
/** A command Claude Code ran without the model, and what it said. */
var LOCAL_COMMAND = /^<(command-name|local-command-)/;
/** What comes after a process's last message is short bookkeeping; the larger read is for a transcript that surprises. */
var TAIL_BYTES = [262144, 16777216];
/**
* The transcript's last message and when it was written, null when these lines hold none. Not a message: Claude Code's
* bookkeeping, what it adds around one (`isMeta`), sub-agents', and a command it ran without the model, which
* a process writes down but does not print.
*/
function lastMessage(lines) {
	for (let i = lines.length - 1; i >= 0; i--) {
		let m;
		try {
			m = JSON.parse(lines[i]);
		} catch {
			continue;
		}
		if (m?.type !== "user" && m?.type !== "assistant" || typeof m.uuid !== "string" || m.isMeta || m.isSidechain) continue;
		const content = m.message?.content;
		if (typeof content === "string" && LOCAL_COMMAND.test(content)) continue;
		return {
			uuid: m.uuid,
			at: Date.parse(m.timestamp) || 0
		};
	}
	return null;
}
/**
* Whether the session went on without a process kept for it (`claude --resume` in a terminal): the last
* message in its transcript is not one the process printed. A transcript without any message counts too,
* there is no telling what it holds. One that is missing or cannot be read does not: a new process would
* have to resume from that same file, while this one has the conversation.
*/
async function missedMessages(p, read) {
	for (const maxBytes of TAIL_BYTES) {
		const tail = await read(maxBytes).catch(() => null);
		if (!tail) return false;
		const last = lastMessage(tail.lines);
		if (last) return !p.seen.has(last.uuid);
		if (tail.whole) break;
	}
	return true;
}
/** How long a kept process may take to be ready before a new one is started instead. */
var WAKE_MS = 3e3;
/**
* Whether a process can be asked to go on at another model or effort. Not back to what Claude Code would pick
* by itself: what a running process is given then is not what a new one starts with.
*/
var canSwitch = (p, model, effort) => (p.model === model || model !== "default") && (p.effort === effort || effort !== null);
/**
* Make a kept process ready for a turn. The session may have left the mode it was started in (a plan
* that was approved, a plan mode the agent entered), so it is always put back. Another model or effort counts
* only once the process says it runs at it: an effort it does not know is accepted, and ignored. The same goes
* for the folders the turn reads from, always sent with the earlier ones: a new list takes the place of the last.
* False: use another process (also when `missed` says the session went on without this one).
*/
function wake(p, to, missed) {
	return new Promise((resolve) => {
		const asked = /* @__PURE__ */ new Map();
		let over = false;
		const done = (ok) => {
			if (over) return;
			over = true;
			clearTimeout(timer);
			p.handlers = { onLine: () => {} };
			resolve(ok);
		};
		const timer = setTimeout(() => done(false), WAKE_MS);
		p.handlers = {
			onLine(line) {
				let m;
				try {
					m = JSON.parse(line);
				} catch {
					return;
				}
				if (m?.type === "user" && m.isReplay && asked.size && LOCAL_COMMAND.test(String(m.message?.content))) return;
				if (startsTurn(line)) return done(false);
				if (m?.type !== "control_response") return;
				const answer = asked.get(m.response?.request_id);
				if (answer && m.response.subtype !== "success") done(false);
				else answer?.(m.response.response ?? {});
			},
			onExit: () => done(false)
		};
		/** The process's answer; a refusal, or none, ends it all. */
		const ask = (request) => new Promise((answered) => {
			const id = `mango-wake-${asked.size}`;
			asked.set(id, answered);
			p.transport.write(JSON.stringify({
				type: "control_request",
				request_id: id,
				request
			})).catch(() => done(false));
		});
		(async () => {
			if (((await ask({
				subtype: "set_permission_mode",
				mode: to.mode
			})).mode ?? to.mode) !== to.mode) return done(false);
			if (p.model !== to.model || p.effort !== to.effort) {
				const named = p.model === to.model ? null : (await ask({
					subtype: "set_model",
					model: to.model
				})).model ?? "";
				if (p.effort !== to.effort) await ask({
					subtype: "apply_flag_settings",
					settings: { effortLevel: to.effort }
				});
				const { applied } = await ask({ subtype: "get_settings" });
				if (named !== null && (!named || applied?.model !== named)) return done(false);
				if (to.effort !== null && applied?.effort !== to.effort) return done(false);
				p.model = to.model;
				p.effort = to.effort;
			}
			const dirs = [.../* @__PURE__ */ new Set([...p.readDirs, ...to.readDirs])];
			if (dirs.length > p.readDirs.length) {
				await ask({
					subtype: "apply_flag_settings",
					settings: { permissions: { additionalDirectories: dirs } }
				});
				const granted = (await ask({ subtype: "get_settings" })).effective?.permissions?.additionalDirectories;
				if (!Array.isArray(granted) || !dirs.every((d) => granted.includes(d))) return done(false);
				p.readDirs = dirs;
			}
			done(!await missed());
		})();
	});
}
function run$2(options) {
	const { cwd, emit } = options;
	/** The folder the session works in now: `cwd` until it enters (or leaves) a worktree. */
	let workdir = cwd;
	const moveTo = (path, branch) => {
		if (!path || !movedFrom(workdir, path)) return;
		workdir = path;
		emit({
			type: "workdir",
			path,
			branch
		});
	};
	let transport = null;
	/** The CLI process of this run, for the keeper once the turn is over. */
	let proc = null;
	/**
	* The process's running cost total from before this run: a kept process counts on, and one that resumes
	* takes over what its session had spent. Null until the CLI said (`askSpent`).
	*/
	let spentBefore = options.sessionId ? null : 0;
	/** The model has answered something: the running total may hold part of this run. */
	let spending = false;
	let sessionId = options.sessionId;
	let ended = false;
	let interrupted = false;
	/** What this run has used, summed over its results. */
	let runUsage = null;
	let lastStderr = "";
	let seq = 0;
	let killTimer;
	/**
	* User messages written to stdin, and how many the CLI has taken in (it echoes each one with
	* `isReplay` when it reads it). A message sent mid-turn ("steering") is read at the next step;
	* one that arrives as the turn finishes becomes a follow-up turn, so the run lasts until it is answered.
	*/
	let sentMessages = 0;
	let readMessages = 0;
	/** Streaming state of the assistant message being received. */
	let messageId = "";
	const blocks = /* @__PURE__ */ new Map();
	const streamedMessages = /* @__PURE__ */ new Set();
	/** Every tool call, the main conversation's and the sub-agents' (`scope`: the sub-agent it belongs to). */
	const tools = /* @__PURE__ */ new Map();
	/**
	* Control requests waiting for the user (tool approvals, questions, MCP forms): what to answer
	* for a decision, and what to answer when the run is stopped first.
	*/
	const pendingApprovals = /* @__PURE__ */ new Map();
	/** Sub-agents by the id of the Agent call that started them. */
	const subagents = /* @__PURE__ */ new Map();
	/** Claude Code's tasks by task id. `shown`: reported as a background task. */
	const tasks = /* @__PURE__ */ new Map();
	const runningTasks = () => [...tasks.values()].filter((t) => t.shown && !t.ended).length;
	/**
	* After `result` the run may stay open for background tasks: `idle` until Claude Code starts
	* another turn by itself (`resume`, with the finished tasks as the reason) or the user steers.
	*/
	let idle = false;
	let finishedWhileIdle = [];
	/** When the newest model request started: a task that ends after it may still get an answer. */
	let requestStartedAt = 0;
	let settleTimer;
	/** Control requests this adapter sent and waits on (`get_task_output`). */
	const requests = /* @__PURE__ */ new Map();
	/**
	* The turn is over and the run ends as soon as the context window has been read: nothing
	* new goes in meanwhile (a message sent now becomes the next turn).
	*/
	let closing = false;
	/** Claude Code started another turn while the run was closing: not a process to keep. */
	let wentOn = false;
	/** The turn was stopped, or failed on a passing error, and the CLI is done with it. */
	let cutShort = false;
	/** What the last answer says its request failed on. */
	let failedOn;
	let exited = false;
	const end = (status, error) => {
		if (ended) return;
		ended = true;
		clearTimeout(killTimer);
		clearTimeout(settleTimer);
		for (const id of pendingApprovals.keys()) emit({
			type: "approval-cancelled",
			id
		});
		pendingApprovals.clear();
		for (const resolve of requests.values()) resolve(null);
		requests.clear();
		emit({
			type: "turn-end",
			status,
			error
		});
		if ((cutShort || status === "done" && closing) && !exited && !wentOn && !runningTasks() && !movedFrom(cwd, workdir) && !changesSession(options.prompt) && options.keeper && proc && sessionId) options.keeper.keep(processKey(sessionId), proc);
		else transport?.closeStdin().catch(() => {});
	};
	const send = (obj) => transport?.write(JSON.stringify(obj)).catch(() => {});
	/** The user decided on a pending control request: an approval (true/false) or answers (null: dismissed). */
	const decide = (id, value) => {
		const pending = pendingApprovals.get(id);
		if (!pending) return;
		pendingApprovals.delete(id);
		send({
			type: "control_response",
			response: {
				subtype: "success",
				request_id: id,
				response: pending.reply(value)
			}
		});
	};
	const scoped = (scope) => scope ? { agent: scope } : {};
	/** Nothing is left running: end now, or give Claude Code a moment to answer a task that just finished. */
	const settle = () => {
		clearTimeout(settleTimer);
		settleTimer = setTimeout(() => {
			if (idle && !runningTasks()) finishTurn();
		}, RESUME_GRACE_MS);
	};
	/** Claude Code started a turn: after `result`, that is it answering a finished background task. */
	const onTurnActivity = () => {
		requestStartedAt = Date.now();
		if (closing) wentOn = true;
		if (!idle) return;
		idle = false;
		clearTimeout(settleTimer);
		const reason = finishedWhileIdle.join("\n") || "A background task finished.";
		finishedWhileIdle = [];
		emit({
			type: "resume",
			reason
		});
	};
	const startTool = (id, name, input, scope) => {
		if (isAgentTool(name) && input && !subagents.has(id)) {
			const background = input.run_in_background === true;
			subagents.set(id, {
				ended: false,
				background
			});
		}
		const shape = describeTool(name, input, cwd);
		const before = tools.get(id);
		const known = !!before;
		if (before && JSON.stringify(before.shape) === JSON.stringify(shape)) return;
		tools.set(id, {
			name,
			shape,
			scope
		});
		if (!known) emit({
			type: "tool-start",
			id,
			tool: shape.tool,
			label: shape.label,
			target: shape.target,
			...shape.description ? { description: shape.description } : {},
			...scoped(scope)
		});
		if (known || shape.summary || shape.diff?.length) emit({
			type: "tool-update",
			id,
			target: shape.target,
			...shape.description ? { description: shape.description } : {},
			summary: shape.summary,
			diff: shape.diff?.length ? shape.diff : void 0,
			...scoped(scope)
		});
		if (isAgentTool(name) && input) startSubagent(id, input, scope);
	};
	const announced = /* @__PURE__ */ new Set();
	function startSubagent(id, input, scope) {
		if (announced.has(id)) return;
		announced.add(id);
		emit({
			type: "subagent-start",
			id,
			...scope ? { parent: scope } : {},
			title: String(input.description || input.subagent_type || "Sub-agent"),
			agentType: typeof input.subagent_type === "string" ? input.subagent_type : void 0,
			prompt: typeof input.prompt === "string" ? input.prompt : void 0,
			background: subagents.get(id)?.background
		});
	}
	function endSubagent(id, status) {
		const sub = subagents.get(id);
		if (!sub || sub.ended || !announced.has(id)) return;
		sub.ended = true;
		emit({
			type: "subagent-end",
			id,
			status
		});
	}
	function onStreamEvent(e) {
		switch (e.type) {
			case "message_start": {
				onTurnActivity();
				const used = claudeRequestTokens(e.message?.usage);
				if (used !== null) {
					const at = Date.now();
					emit({
						type: "context",
						usage: {
							used,
							max: 0,
							at
						}
					});
					const ttlMs = claudeCacheTtl(e.message?.usage);
					emit({
						type: "cache",
						at,
						...ttlMs ? { ttlMs } : {}
					});
				}
				messageId = e.message?.id ?? `m${++seq}`;
				streamedMessages.add(messageId);
				blocks.clear();
				break;
			}
			case "content_block_start": {
				const b = e.content_block ?? {};
				if (b.type === "text") {
					blocks.set(e.index, {
						kind: "text",
						id: `${messageId}:${e.index}`,
						json: "",
						name: "",
						started: Date.now()
					});
					if (b.text) emit({
						type: "text-delta",
						id: `${messageId}:${e.index}`,
						text: b.text
					});
				} else if (b.type === "thinking") {
					const id = `${messageId}:${e.index}`;
					blocks.set(e.index, {
						kind: "thinking",
						id,
						json: "",
						name: "",
						started: Date.now()
					});
					emit({
						type: "thinking-delta",
						id,
						text: b.thinking ?? ""
					});
				} else if (b.type === "tool_use") {
					blocks.set(e.index, {
						kind: "tool",
						id: b.id,
						json: "",
						name: b.name,
						started: Date.now()
					});
					startTool(b.id, b.name, void 0);
				}
				break;
			}
			case "content_block_delta": {
				const blk = blocks.get(e.index);
				const d = e.delta ?? {};
				if (!blk) break;
				if (d.type === "text_delta" && d.text) emit({
					type: "text-delta",
					id: blk.id,
					text: d.text
				});
				else if (d.type === "thinking_delta" && d.thinking) emit({
					type: "thinking-delta",
					id: blk.id,
					text: d.thinking
				});
				else if (d.type === "input_json_delta") blk.json += d.partial_json ?? "";
				break;
			}
			case "content_block_stop": {
				const blk = blocks.get(e.index);
				if (!blk) break;
				if (blk.kind === "thinking") emit({
					type: "thinking-end",
					id: blk.id,
					seconds: Math.round((Date.now() - blk.started) / 1e3)
				});
				else if (blk.kind === "tool") {
					let input;
					try {
						input = blk.json ? JSON.parse(blk.json) : {};
					} catch {
						input = void 0;
					}
					if (input !== void 0) startTool(blk.id, blk.name, input);
				}
				break;
			}
		}
	}
	/** Full assistant message. With partial streaming on it mostly repeats what the deltas built. */
	function onAssistant(m) {
		const msg = m.message ?? {};
		failedOn = m.error;
		const streamed = streamedMessages.has(msg.id);
		if (!streamed) onTurnActivity();
		(Array.isArray(msg.content) ? msg.content : []).forEach((b, i) => {
			if (b.type === "tool_use") startTool(b.id, b.name, b.input);
			else if (!streamed && b.type === "text" && b.text) emit({
				type: "text",
				id: `${msg.id ?? `m${++seq}`}:a${i}`,
				text: b.text
			});
		});
		if (msg.error || m.error) lastStderr = String(msg.error ?? m.error);
	}
	/** A message of a sub-agent: what it says and thinks, and its tool calls and their results. Never partial. */
	function onSubagentMessage(m, scope) {
		if (m.type === "user") return onToolResults(m);
		if (m.type !== "assistant") return;
		const msg = m.message ?? {};
		(Array.isArray(msg.content) ? msg.content : []).forEach((b, i) => {
			const id = `${scope}:${m.uuid ?? msg.id ?? ++seq}:${i}`;
			if (b.type === "tool_use") startTool(b.id, b.name, b.input, scope);
			else if (b.type === "text" && b.text) emit({
				type: "text",
				id,
				text: b.text,
				agent: scope
			});
			else if (b.type === "thinking" && b.thinking) {
				emit({
					type: "thinking-delta",
					id,
					text: b.thinking,
					agent: scope
				});
				emit({
					type: "thinking-end",
					id,
					agent: scope
				});
			}
		});
	}
	/** Tool results come back as a user message. */
	function onUser(m) {
		if (m.isReplay) {
			readMessages++;
			return;
		}
		onToolResults(m);
	}
	function onToolResults(m) {
		const content = Array.isArray(m.message?.content) ? m.message.content : [];
		for (const b of content) {
			if (b.type !== "tool_result") continue;
			const t = tools.get(b.tool_use_id);
			const text = resultText(b.content);
			const isError = b.is_error === true;
			const extra = m.tool_use_result ?? m.toolUseResult;
			const diff = patchDiff(extra?.structuredPatch) ?? (t?.shape.diff?.length ? t.shape.diff : void 0);
			let summary = t?.shape.summary;
			let output;
			if (t?.shape.tool === "bash" || isError) output = clip(text);
			else if (isAgentTool(t?.name)) output = clip(agentReport(extra) ?? text) || void 0;
			else if (t?.shape.tool === "search" || t?.shape.tool === "other" || t?.shape.tool === "web") output = text ? clip(text) : void 0;
			const images = resultImages(b.content);
			if (isError) summary = "failed";
			else if (t?.shape.tool === "bash" && (t.shape.background || /running in background with ID/i.test(text))) summary = "in background";
			else if (t?.shape.tool === "read" && images.length) summary = images.length === 1 ? "image" : `${images.length} images`;
			else if (t?.shape.tool === "read") {
				const n = typeof extra?.file?.numLines === "number" ? extra.file.numLines : text ? text.split("\n").length : 0;
				summary = n ? `${n} lines` : void 0;
			} else if (diff && t?.shape.tool === "edit") summary = counts(diff);
			else if (diff && t?.shape.tool === "write") summary = `+${diff.filter((l) => l.kind === "add").length}`;
			const sub = subagents.get(b.tool_use_id);
			if (sub && !isError && (sub.background || extra?.status === "async_launched")) summary = "in background";
			const failure = isError && typeof extra === "string" && !/\b(?:interrupted|cancelled|canceled|timed? out|timeout|background)\b/i.test(extra) ? /^Error: Exit code ([1-9]\d{0,8})(?:\r?\n|$)/.exec(extra) : null;
			const succeeded = !isError && extra?.interrupted === false && typeof extra.stdout === "string" && [
				extra.exitCode,
				extra.exit_code,
				extra.returnCodeInterpretation,
				extra.exitMeaning,
				extra.hiddenRunFailure,
				extra.timedOutAfterMs
			].every((x) => x === void 0);
			const code = failure ? Number(failure[1]) : succeeded ? 0 : extra?.exitCode ?? extra?.exit_code;
			const exited = t?.name === "Bash" && !interrupted && !t.shape.background && content.length === 1 && summary !== "in background" && !extra?.interrupted && !extra?.backgroundTaskId && !extra?.background_task_id && !extra?.timedOut && !extra?.timed_out && !extra?.partial && !extra?.signal && !extra?.cancelled && !extra?.canceled && (extra?.status === void 0 || extra.status === "completed" || extra.status === "exited") && Number.isSafeInteger(code) && (!isError || code !== 0) && (extra.exitCode === void 0 || extra.exitCode === code) && (extra.exit_code === void 0 || extra.exit_code === code);
			emit({
				type: "tool-end",
				id: b.tool_use_id,
				status: isError || exited && code !== 0 ? "error" : "ok",
				summary,
				output,
				diff,
				...exited ? {
					exitCode: code,
					final: true
				} : {},
				...images.length ? { images } : {},
				...scoped(t?.scope)
			});
			if (!isError && !t?.scope && extra && typeof extra === "object") worktreeMove(t?.name, extra);
			if (sub && (isError || !(sub.background || extra?.status === "async_launched"))) endSubagent(b.tool_use_id, isError ? interrupted ? "stopped" : "error" : "done");
		}
	}
	/** EnterWorktree / ExitWorktree finished: their structured result says where the session is now. */
	function worktreeMove(name, extra) {
		const str = (v) => typeof v === "string" && v ? v : null;
		if (name === "EnterWorktree") {
			const path = str(extra.worktreePath);
			if (path) moveTo(path, str(extra.worktreeBranch));
		} else if (name === "ExitWorktree") {
			const path = str(extra.restoredCwd) ?? str(extra.originalCwd);
			if (path) moveTo(path, null);
		}
	}
	function showTask(id) {
		const task = tasks.get(id);
		if (ended || !task || task.shown || task.ended) return;
		task.shown = true;
		const tool = task.toolId ? tools.get(task.toolId) : void 0;
		if (tool?.name === "Bash") tool.shape.background = true;
		emit({
			type: "task-start",
			id,
			kind: task.kind,
			title: task.title,
			...task.toolId ? { toolId: task.toolId } : {}
		});
	}
	function finishTask(id, status, summary) {
		const task = tasks.get(id);
		if (ended || !task || task.ended) return;
		task.ended = true;
		task.endedAt = Date.now();
		if (task.toolId) {
			if (subagents.get(task.toolId)?.background) endSubagent(task.toolId, status);
		}
		if (!task.shown) return;
		emit({
			type: "task-end",
			id,
			status,
			...summary ? { summary } : {}
		});
		if (!idle) return;
		const what = task.kind === "agent" ? "Sub-agent" : task.kind === "command" ? "Background command" : "Background task";
		const how = status === "done" ? "finished" : status === "error" ? "failed" : "was stopped";
		finishedWhileIdle.push(`${what} ${how}: ${task.title}`);
		if (!runningTasks()) settle();
	}
	function onSystem(m) {
		switch (m.subtype) {
			case "init":
				if (m.session_id) {
					sessionId = m.session_id;
					emit({
						type: "session",
						sessionId: m.session_id
					});
				}
				if (options.sessionId && typeof m.cwd === "string") {
					const folder = resumedFolder(workdir, m.cwd);
					if (folder) moveTo(folder, null);
				}
				onTurnActivity();
				break;
			case "compact_boundary":
				if (m.compact_metadata?.trigger === "manual") emit({ type: "compacted" });
				break;
			case "task_started": {
				const id = typeof m.task_id === "string" ? m.task_id : "";
				if (!id || m.ambient || tasks.get(id)?.shown) break;
				const toolId = typeof m.tool_use_id === "string" ? m.tool_use_id : void 0;
				tasks.set(id, {
					toolId,
					kind: taskKind(m.task_type),
					title: String(m.description || "Background task"),
					shown: false,
					ended: false
				});
				const sub = toolId ? subagents.get(toolId) : void 0;
				if (sub) {
					sub.taskId = id;
					if (m.is_backgrounded) sub.background = true;
				}
				if (m.is_backgrounded) showTask(id);
				break;
			}
			case "task_updated": {
				const id = typeof m.task_id === "string" ? m.task_id : "";
				const task = tasks.get(id);
				const patch = m.patch ?? {};
				if (!task) break;
				if (typeof patch.description === "string" && patch.description && patch.description !== task.title) {
					task.title = patch.description;
					if (task.shown && !task.ended) emit({
						type: "task-update",
						id,
						title: task.title
					});
				}
				if (patch.is_backgrounded === true) {
					const sub = task.toolId ? subagents.get(task.toolId) : void 0;
					if (sub) sub.background = true;
					showTask(id);
				}
				const done = taskEnd(patch.status);
				if (done) setTimeout(() => finishTask(id, done, typeof patch.error === "string" ? patch.error : void 0), 500);
				break;
			}
			case "task_progress": {
				const task = tasks.get(m.task_id);
				if (!task?.shown || task.ended) break;
				const activity = typeof m.summary === "string" && m.summary ? m.summary : typeof m.last_tool_name === "string" ? `Using ${m.last_tool_name}` : void 0;
				if (activity) emit({
					type: "task-update",
					id: m.task_id,
					activity
				});
				break;
			}
			case "task_notification": {
				const id = typeof m.task_id === "string" ? m.task_id : "";
				const done = taskEnd(m.status) ?? "done";
				if (tasks.has(id)) finishTask(id, done, typeof m.summary === "string" ? m.summary : void 0);
				else if (typeof m.tool_use_id === "string") endSubagent(m.tool_use_id, done);
				break;
			}
			case "background_tasks_changed": for (const t of Array.isArray(m.tasks) ? m.tasks : []) {
				const id = typeof t?.task_id === "string" ? t.task_id : "";
				if (!id) continue;
				if (tasks.has(id)) {
					showTask(id);
					continue;
				}
				const kind = taskKind(t.task_type);
				const title = String(t.description || "Background task");
				setTimeout(() => {
					if (!tasks.has(id)) tasks.set(id, {
						kind,
						title,
						shown: false,
						ended: false
					});
					showTask(id);
				}, 300);
			}
		}
	}
	function onControlRequest(m) {
		const req = m.request ?? {};
		const requestId = m.request_id;
		if (req.subtype === "can_use_tool") {
			if (req.tool_name === "AskUserQuestion") {
				const questions = parseQuestions(req.input);
				if (!questions.length) {
					send({
						type: "control_response",
						response: {
							subtype: "success",
							request_id: requestId,
							response: {
								behavior: "deny",
								message: "The question had no options to show. Ask it in plain text instead."
							}
						}
					});
					return;
				}
				pendingApprovals.set(requestId, {
					reply: (answers) => Array.isArray(answers) ? {
						behavior: "allow",
						updatedInput: {
							...req.input,
							answers: Object.fromEntries(questions.map((q, i) => [q.question, (answers[i] ?? []).join(", ")]))
						}
					} : {
						behavior: "deny",
						message: "The user dismissed the question without answering. Go on without it, or ask in plain text."
					},
					stopped: {
						behavior: "deny",
						message: "The user stopped the run."
					}
				});
				emit({
					type: "question",
					id: requestId,
					questions,
					...req.tool_use_id ? { toolId: req.tool_use_id } : {}
				});
				return;
			}
			pendingApprovals.set(requestId, {
				reply: (allow) => allow === true ? {
					behavior: "allow",
					updatedInput: req.input
				} : {
					behavior: "deny",
					message: "The user denied this request."
				},
				stopped: {
					behavior: "deny",
					message: "The user stopped the run."
				}
			});
			emit({
				type: "approval",
				id: requestId,
				toolId: req.tool_use_id,
				...approvalFor(req.tool_name, req.input, cwd)
			});
			return;
		}
		if (req.subtype === "elicitation") {
			onElicitation(requestId, req);
			return;
		}
		send({
			type: "control_response",
			response: {
				subtype: "error",
				request_id: requestId,
				error: `Unsupported control request: ${req.subtype}`
			}
		});
	}
	/**
	* An MCP server asks the user something (MCP elicitation), through Claude Code: a form becomes
	* questions, a link one question to confirm, an empty form an approval.
	*/
	function onElicitation(requestId, req) {
		const server = String(req.display_name || req.mcp_server_name || "An MCP server");
		const message = typeof req.message === "string" ? req.message : "";
		const decline = { action: "decline" };
		const respond = (response) => send({
			type: "control_response",
			response: {
				subtype: "success",
				request_id: requestId,
				response
			}
		});
		const title = `${server} asks`;
		if (req.mode === "url" && typeof req.url === "string" && /^https?:\/\//i.test(req.url)) {
			pendingApprovals.set(requestId, {
				reply: (a) => Array.isArray(a) ? { action: "accept" } : decline,
				stopped: { action: "cancel" }
			});
			emit({
				type: "question",
				id: requestId,
				title,
				message,
				questions: [elicitationLink(req.url)]
			});
			return;
		}
		const form = req.mode === "url" ? null : elicitationForm(req.requested_schema, req.property_order);
		if (!form) {
			respond(decline);
			return;
		}
		if (!form.questions.length) {
			pendingApprovals.set(requestId, {
				reply: (allow) => allow === true ? {
					action: "accept",
					content: {}
				} : decline,
				stopped: { action: "cancel" }
			});
			emit({
				type: "approval",
				id: requestId,
				title,
				command: message || server,
				reason: "",
				ask: { kind: "other" }
			});
			return;
		}
		pendingApprovals.set(requestId, {
			reply: (a) => Array.isArray(a) ? {
				action: "accept",
				content: form.content(a)
			} : decline,
			stopped: { action: "cancel" }
		});
		emit({
			type: "question",
			id: requestId,
			title,
			message,
			questions: form.questions
		});
	}
	/** Ask Claude Code something outside the conversation; resolves with its answer, or null. */
	function controlRequest(request, timeoutMs = 5e3) {
		if (ended || !transport) return Promise.resolve(null);
		const id = `mango-${request.subtype}-${++seq}`;
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				requests.delete(id);
				resolve(null);
			}, timeoutMs);
			requests.set(id, (response) => {
				clearTimeout(timer);
				resolve(response);
			});
			send({
				type: "control_request",
				request_id: id,
				request
			});
		});
	}
	/** What `/context` shows, read without a turn; the reading goes out as a `context` event. */
	const readContext = () => controlRequest({ subtype: "get_context_usage" }, 5e3).then((r) => {
		const usage = r && claudeContext(r);
		if (usage && !ended) emit({
			type: "context",
			usage
		});
	});
	/** The turn finished while the CLI still runs: read the context window, then end. */
	const finishTurn = () => {
		if (ended || closing) return;
		closing = true;
		readContext().finally(() => end("done"));
	};
	const stopTaskById = (taskId) => send({
		type: "control_request",
		request_id: `mango-stop-${++seq}`,
		request: {
			subtype: "stop_task",
			task_id: taskId
		}
	});
	function onLine(line) {
		if (ended) return;
		let m;
		try {
			m = JSON.parse(line);
		} catch {
			return;
		}
		if (m.type === "control_response") {
			const id = m.response?.request_id;
			const resolve = requests.get(id);
			if (resolve) {
				requests.delete(id);
				resolve(m.response?.subtype === "success" ? m.response.response ?? {} : null);
			}
			return;
		}
		if (m.type === "assistant" || m.type === "result" || m.type === "stream_event" && m.event?.type === "message_delta") spending = true;
		if (proc && (m.type === "user" || m.type === "assistant") && typeof m.uuid === "string") proc.seen.add(m.uuid);
		if (m.parent_tool_use_id) {
			if (announced.has(m.parent_tool_use_id)) onSubagentMessage(m, m.parent_tool_use_id);
			return;
		}
		switch (m.type) {
			case "system":
				onSystem(m);
				break;
			case "stream_event":
				onStreamEvent(m.event ?? {});
				break;
			case "assistant":
				onAssistant(m);
				break;
			case "user":
				onUser(m);
				break;
			case "control_request":
				onControlRequest(m);
				break;
			case "control_cancel_request": {
				const id = typeof m.request_id === "string" ? m.request_id : "";
				if (pendingApprovals.delete(id)) emit({
					type: "approval-cancelled",
					id
				});
				break;
			}
			case "result": {
				if (m.session_id) {
					sessionId = m.session_id;
					emit({
						type: "session",
						sessionId: m.session_id
					});
				}
				const total = options.provider ? void 0 : m.total_cost_usd;
				if (proc && typeof total === "number") proc.costUsd = total;
				const cost = typeof total === "number" && spentBefore !== null ? Math.max(0, total - spentBefore) : void 0;
				const spent = addClaudeUsage(runUsage, {
					...m,
					total_cost_usd: cost
				});
				if (spent && spent !== runUsage) {
					runUsage = spent;
					emit({
						type: "usage",
						usage: spent
					});
				}
				cutShort = (interrupted || !!m.is_error && PASSING_ERRORS.has(String(failedOn))) && readMessages >= sentMessages && !isSlash(options.prompt);
				if (interrupted) end("stopped");
				else if (readMessages < sentMessages && !m.is_error && (!m.subtype || m.subtype === "success")) break;
				else if (m.is_error || m.subtype && m.subtype !== "success") {
					const raw = typeof m.result === "string" && m.result ? m.result : Array.isArray(m.errors) ? m.errors.join("\n") : String(m.subtype ?? "");
					end("error", friendlyError(raw, options.provider));
				} else if (runningTasks()) {
					idle = true;
					emit({ type: "answered" });
					readContext();
				} else if ([...tasks.values()].some((t) => t.shown && (t.endedAt ?? 0) >= requestStartedAt)) {
					idle = true;
					finishedWhileIdle = [];
					settle();
				} else finishTurn();
				break;
			}
		}
	}
	const args = [
		"-p",
		"--output-format",
		"stream-json",
		"--input-format",
		"stream-json",
		"--verbose",
		"--include-partial-messages",
		"--replay-user-messages",
		"--permission-prompt-tool",
		"stdio",
		"--permission-mode",
		MODES[options.mode] ?? "default"
	];
	const model = options.model || "default";
	const effort = options.effort || null;
	const mcp = claudeMcp(options.mcpServers ?? [], options.browserMcp);
	args.push(...mcp.args);
	if (options.appendSystemPrompt) args.push("--append-system-prompt", options.appendSystemPrompt);
	/**
	* What a process was started with, and the conversation it holds: a later turn must share all of it. Not the
	* model and the effort, which a process can be asked to change (`canSwitch`), nor the folders it can read (`wake`).
	*/
	const processKey = (session) => JSON.stringify([
		options.provider ?? "",
		cwd,
		args,
		mcp.env,
		session
	]);
	const readDirs = options.readDirs ?? [];
	const startArgs = [
		...args,
		...model !== "default" ? ["--model", model] : [],
		...effort ? ["--effort", effort] : [],
		...options.sessionId ? ["--resume", options.sessionId] : [],
		...readDirs.flatMap((dir) => ["--add-dir", dir])
	];
	const handlers = {
		onLine,
		onStderr: (l) => {
			if (l.trim()) lastStderr = l;
		},
		onExit: (code) => {
			exited = true;
			if (ended) return;
			if (interrupted) end("stopped");
			else if (closing) end("done");
			else if (idle && code === 0) end("done");
			else end("error", friendlyError(lastStderr || `Claude Code exited with code ${code ?? "unknown"} before finishing.`, options.provider));
		}
	};
	/**
	* What the session a new process resumes had spent. Asked along with the prompt, so nothing waits for it
	* (the CLI looks up the plan's limits first, over the network): the total is the one from before this run
	* only while the model has answered nothing.
	*/
	const askSpent = () => {
		requests.set("mango-spent", (r) => {
			const total = r?.session?.total_cost_usd;
			if (!spending && typeof total === "number") spentBefore = total;
		});
		send({
			type: "control_request",
			request_id: "mango-spent",
			request: {
				subtype: "get_usage",
				skip_behaviors: true
			}
		});
	};
	const sendPrompt = () => {
		if (!isSlash(options.prompt)) sentMessages++;
		send({
			type: "user",
			message: {
				role: "user",
				content: userContent(options)
			}
		});
		if (!ended && !interrupted && !isCompact(options.prompt)) options.onSteerReady?.();
	};
	const start = () => {
		const p = {
			handlers,
			readDirs,
			model,
			effort,
			seen: /* @__PURE__ */ new Set(),
			costUsd: 0,
			wakes: startsTurn
		};
		options.spawn(startArgs, {
			onLine: (line) => p.handlers.onLine(line),
			onStderr: (line) => p.handlers.onStderr?.(line),
			onExit: (code) => p.handlers.onExit?.(code)
		}, Object.keys(mcp.env).length ? mcp.env : void 0).then((t) => {
			transport = t;
			if (ended) {
				t.kill().catch(() => {});
				return;
			}
			proc = Object.assign(p, { transport: t });
			send({
				type: "control_request",
				request_id: "mango-init",
				request: {
					subtype: "initialize",
					forwardSubagentText: true
				}
			});
			if (options.sessionId && !options.provider) askSpent();
			if (options.needContext) readContext();
			sendPrompt();
		}).catch((err) => {
			end("error", err instanceof Error ? err.message : String(err));
		});
	};
	let grantedDirs = new Set(readDirs);
	const kept = options.keeper?.take(processKey(options.sessionId), (p) => canSwitch(p, model, effort));
	if (!kept) start();
	else {
		const { readTranscript, sessionId: session } = options;
		const missed = async () => !!readTranscript && !!session && missedMessages(kept, (maxBytes) => readTranscript(session, maxBytes));
		wake(kept, {
			mode: MODES[options.mode] ?? "default",
			model,
			effort,
			readDirs
		}, missed).then((awake) => {
			if (!awake || ended || interrupted) kept.transport.kill().catch(() => {});
			if (ended) return;
			if (interrupted) return end("stopped");
			if (!awake) return start();
			kept.handlers = handlers;
			proc = kept;
			transport = kept.transport;
			spentBefore = kept.costUsd;
			grantedDirs = new Set(kept.readDirs);
			if (options.needContext) readContext();
			sendPrompt();
		});
	}
	return {
		async steer(input) {
			if (ended || closing || interrupted || !transport || (input.readDirs ?? []).some((d) => !grantedDirs.has(d))) return false;
			if (isSlash(input.prompt) || isCompact(options.prompt)) return false;
			if (idle) {
				idle = false;
				finishedWhileIdle = [];
				clearTimeout(settleTimer);
			}
			sentMessages++;
			await send({
				type: "user",
				message: {
					role: "user",
					content: userContent(input)
				}
			});
			return true;
		},
		respondApproval(id, allow) {
			decide(id, allow);
		},
		answerQuestion(id, answers) {
			decide(id, answers);
		},
		interrupt() {
			if (ended || closing || interrupted) return;
			interrupted = true;
			for (const [id, pending] of pendingApprovals) send({
				type: "control_response",
				response: {
					subtype: "success",
					request_id: id,
					response: pending.stopped
				}
			});
			for (const [id, task] of tasks) if (task.shown && !task.ended) stopTaskById(id);
			if (idle) {
				end("stopped");
				const t = transport;
				setTimeout(() => t?.kill().catch(() => {}), 5e3);
				return;
			}
			send({
				type: "control_request",
				request_id: `interrupt-${Date.now()}`,
				request: { subtype: "interrupt" }
			});
			killTimer = setTimeout(() => {
				transport?.kill().catch(() => {});
				end("stopped");
			}, 4e3);
		},
		wrapUp() {
			if (ended || closing || interrupted || !idle) return;
			for (const [id, task] of tasks) {
				if (!task.shown || task.ended) continue;
				stopTaskById(id);
				finishTask(id, "stopped");
			}
			end("done");
			const t = transport;
			setTimeout(() => t?.kill().catch(() => {}), 5e3);
		},
		stopTask(id) {
			if (ended) return;
			const taskId = tasks.has(id) ? id : subagents.get(id)?.taskId;
			if (taskId) stopTaskById(taskId);
		},
		async taskOutput(id) {
			const r = await controlRequest({
				subtype: "get_task_output",
				task_id: id
			});
			if (!r) return null;
			const text = [
				r.output,
				r.content,
				r.text,
				r.tail
			].find((v) => typeof v === "string");
			return typeof text === "string" ? text : null;
		}
	};
}
/**
* The effort Claude Code runs a model at when none is chosen, from its `get_settings` answer:
* the per-model setting (keyed by the resolved model id), else the global one, else what it
* reports as applied for the model it would start with. Unknown for any other model.
*/
function defaultEffortFor(resolved, settings, efforts) {
	if (!resolved || !efforts.length) return void 0;
	const level = settings?.effective?.modelSettings?.[resolved]?.effortLevel ?? settings?.effective?.effortLevel ?? (settings?.applied?.model === resolved ? settings.applied.effort : void 0);
	return typeof level === "string" && efforts.includes(level) ? level : void 0;
}
/** The id a listed model runs as: an alias (`opus`) says which one it stands for now. */
var resolvedId = (m) => String(m.resolvedModel ?? m.value);
/** A version Claude Code lists by its full id. The others are aliases, each the latest of its family. */
var isPinned = (m) => m.value.startsWith("claude-");
/**
* Claude Code's `initialize` models and `get_settings` answer (null: none) as the picker's list: "Default", the aliases as
* the CLI orders them, then the pinned versions, the newest first. `efforts`: the default levels that were asked for, by id.
*
* The CLI describes "Default" by the account's own model, also where the project's settings name another: `applied.model`
* is the one that really runs. When that is unknown or not listed, `runs` stays out.
*/
function claudeModels(list, settings, efforts = /* @__PURE__ */ new Map()) {
	const all = list.filter((x) => typeof x?.value === "string");
	const listed = (x) => {
		const levels = x.supportsEffort && Array.isArray(x.supportedEffortLevels) ? x.supportedEffortLevels.map(String) : [];
		const defaultEffort = defaultEffortFor(resolvedId(x), settings, levels) ?? efforts.get(x.value);
		return {
			id: x.value,
			label: String(x.displayName ?? x.value),
			hint: x.description || void 0,
			efforts: levels,
			defaultEffort
		};
	};
	const aliases = all.filter((x) => x.value !== "default" && !isPinned(x));
	const pinned = all.filter(isPinned);
	const models = [...aliases.map(listed), ...pinned.map(listed).sort(byVersion)];
	const own = all.find((x) => x.value === "default");
	if (!own) return models;
	const applied = settings?.applied?.model;
	const running = applied ? [...aliases, ...pinned].find((x) => resolvedId(x) === applied) : void 0;
	const { label, hint, efforts: levels, defaultEffort } = listed(running ?? own);
	const about = !applied || applied === resolvedId(own) ? own.description : running ? [label, hint].filter(Boolean).join(" · ") : modelTitle(String(applied));
	return [{
		id: "default",
		label: "Default",
		hint: about ? `Claude Code's choice: ${about}` : void 0,
		efforts: levels,
		defaultEffort,
		...running ? { runs: running.value } : {}
	}, ...models];
}
/** How long the CLI may stay silent when asked for a default effort: it answers in milliseconds, or not at all. */
var EFFORT_WAIT_MS = 1e3;
/**
* Claude Code's own model list: the `initialize` control request answers with every
* model the account can use and the effort levels each accepts, and `get_settings`
* with the model that runs by default and its effort. No prompt is sent.
*
* The effort the other aliases run at by default is known once the process is switched to each. Pinned
* versions are left out: the CLI checks those with the API first, a second for each.
*/
function listModels$2(spawn) {
	return new Promise((resolve, reject) => {
		let transport = null;
		let done = false;
		let list = null;
		let settings = null;
		let silence;
		const efforts = /* @__PURE__ */ new Map();
		const waiting = /* @__PURE__ */ new Map();
		/** What is known by now is the list: one without defaults beats none (an older CLI may not answer get_settings). */
		const finish = (why) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			clearTimeout(silence);
			transport?.kill().catch(() => {});
			if (list) resolve(claudeModels(list, settings, efforts));
			else reject(new Error(why ?? "Claude Code did not list its models."));
		};
		const timer = setTimeout(() => finish("Claude Code took too long to list its models."), 3e4);
		let written = Promise.resolve();
		/** The answer to one control request, null when the CLI refuses it. */
		const ask = (request) => new Promise((answer) => {
			const id = `mango-models-${waiting.size}`;
			waiting.set(id, answer);
			written = written.then(() => transport?.write(JSON.stringify({
				type: "control_request",
				request_id: id,
				request
			}))).catch(() => {});
		});
		async function askEfforts() {
			const unknown = list.filter((x) => typeof x?.value === "string" && x.value !== "default" && !isPinned(x) && x.supportsEffort && !defaultEffortFor(resolvedId(x), settings, x.supportedEffortLevels ?? []));
			for (const x of unknown) {
				clearTimeout(silence);
				silence = setTimeout(() => finish(), EFFORT_WAIT_MS);
				if (!await ask({
					subtype: "set_model",
					model: x.value
				})) return;
				const applied = (await ask({ subtype: "get_settings" }))?.applied;
				if (applied?.model === resolvedId(x) && x.supportedEffortLevels?.includes(applied.effort)) efforts.set(x.value, applied.effort);
			}
		}
		spawn([
			"-p",
			"--output-format",
			"stream-json",
			"--input-format",
			"stream-json",
			"--verbose"
		], {
			onLine(line) {
				let m;
				try {
					m = JSON.parse(line);
				} catch {
					return;
				}
				if (m?.type !== "control_response") return;
				waiting.get(m.response?.request_id)?.(m.response.subtype === "success" ? m.response.response ?? {} : null);
			},
			onExit: () => finish("Claude Code exited before listing its models.")
		}).then(async (t) => {
			transport = t;
			if (done) {
				t.kill().catch(() => {});
				return;
			}
			const models = ask({ subtype: "initialize" }).then((r) => {
				if (Array.isArray(r?.models)) list = r.models;
				else finish();
			});
			const current = ask({ subtype: "get_settings" }).then((r) => {
				settings = r;
			});
			await Promise.all([models, current]);
			if (!done && settings?.applied?.model) await askEfforts();
			finish();
		}).catch((err) => finish(err instanceof Error ? err.message : String(err)));
	});
}
/**
* Commands Mango does not offer: the composer's own chips set model and effort, `/clear` is
* Mango's (a new conversation in the same chat), and the rest only change the terminal UI
* or are internal plumbing.
*/
var HIDDEN_COMMANDS = /* @__PURE__ */ new Set([
	"clear",
	"model",
	"effort",
	"fast",
	"color",
	"focus",
	"heapdump",
	"config",
	"rename",
	"exit",
	"workflow-launch-exec"
]);
/** A command's description, without the "(user)" source tag or "(plugin)" prefix Claude Code adds. */
var commandDescription = (raw) => typeof raw === "string" ? raw.replace(/\s*\((user|project|plugin|bundled|dynamic workflow)\)\s*$/i, "").replace(/^\([\w.:-]+\)\s*/, "").trim() : "";
/**
* The slash commands Claude Code runs in this project: its built-ins that work without the
* terminal UI, the user's and the project's commands, and skills. Read from the `initialize`
* answer; no prompt is sent.
*/
function listCommands$2(spawn) {
	return new Promise((resolve, reject) => {
		let transport = null;
		let done = false;
		const finish = (commands, why) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			transport?.kill().catch(() => {});
			if (commands) resolve(commands);
			else reject(new Error(why ?? "Claude Code did not list its commands."));
		};
		const timer = setTimeout(() => finish(null, "Claude Code took too long to list its commands."), 3e4);
		spawn([
			"-p",
			"--output-format",
			"stream-json",
			"--input-format",
			"stream-json",
			"--verbose"
		], {
			onLine(line) {
				let m;
				try {
					m = JSON.parse(line);
				} catch {
					return;
				}
				if (m?.type !== "control_response" || m.response?.request_id !== "mango-commands") return;
				const list = m.response?.response?.commands;
				if (!Array.isArray(list)) return finish(null);
				const out = [];
				for (const c of list) {
					const name = typeof c?.name === "string" ? c.name : "";
					const description = commandDescription(c.description);
					if (!name || name.startsWith("_") || HIDDEN_COMMANDS.has(name) || /^\(removed\)|^renamed to/i.test(description)) continue;
					if (out.some((o) => o.name === name)) continue;
					out.push({
						name,
						...description ? { description } : {},
						...typeof c.argumentHint === "string" && c.argumentHint ? { argumentHint: c.argumentHint } : {},
						...Array.isArray(c.aliases) && c.aliases.length ? { aliases: c.aliases.map(String) } : {}
					});
				}
				finish(out);
			},
			onExit: () => finish(null, "Claude Code exited before listing its commands.")
		}).then((t) => {
			transport = t;
			if (done) {
				t.kill().catch(() => {});
				return;
			}
			t.write(JSON.stringify({
				type: "control_request",
				request_id: "mango-commands",
				request: { subtype: "initialize" }
			})).catch(() => {});
		}).catch((err) => finish(null, err instanceof Error ? err.message : String(err)));
	});
}
/** "max" → "Max", "team_premium" → "Team premium". */
var planName = (raw) => typeof raw === "string" && raw ? raw.charAt(0).toUpperCase() + raw.slice(1).replace(/_/g, " ") : null;
var resetTime = (raw) => {
	const t = typeof raw === "string" ? Date.parse(raw) : NaN;
	return Number.isFinite(t) ? t : null;
};
var clampPercent = (n) => typeof n === "number" && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
/** The `rate_limits` of a `get_usage` answer → windows, 5-hour first. */
function claudeUsageWindows(limits) {
	const out = [];
	const add = (id, label, percent, resets) => {
		const p = clampPercent(percent);
		if (p !== null && !out.some((w) => w.id === id)) out.push({
			id,
			label,
			percent: p,
			resetsAt: resetTime(resets)
		});
	};
	if (Array.isArray(limits?.limits)) for (const l of limits.limits) {
		const model = l?.scope?.model?.display_name;
		if (l?.kind === "session") add("five-hour", "5-hour", l.percent, l.resets_at);
		else if (l?.kind === "weekly_all") add("weekly", "Weekly", l.percent, l.resets_at);
		else if (l?.group === "weekly" && typeof model === "string" && model) add(`weekly:${model.toLowerCase()}`, `Weekly · ${model}`, l.percent, l.resets_at);
	}
	for (const [key, id, label] of [
		[
			"five_hour",
			"five-hour",
			"5-hour"
		],
		[
			"seven_day",
			"weekly",
			"Weekly"
		],
		[
			"seven_day_opus",
			"weekly:opus",
			"Weekly · Opus"
		],
		[
			"seven_day_sonnet",
			"weekly:sonnet",
			"Weekly · Sonnet"
		]
	]) {
		const w = limits?.[key];
		if (w) add(id, label, w.utilization, w.resets_at);
	}
	const rank = (w) => w.id === "five-hour" ? 0 : w.id === "weekly" ? 1 : 2;
	return out.sort((a, b) => rank(a) - rank(b));
}
/**
* The plan's usage limits: the `get_usage` control request answers with what `/usage`
* shows (the 5-hour session, the week, per-model weekly limits). No prompt is sent.
*/
function readUsage$2(spawn) {
	return new Promise((resolve, reject) => {
		let transport = null;
		let done = false;
		const finish = (usage, why) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			transport?.kill().catch(() => {});
			if (usage) resolve(usage);
			else reject(new Error(why ?? "Claude Code did not report its usage."));
		};
		const timer = setTimeout(() => finish(null, "Claude Code took too long to report its usage."), 3e4);
		spawn([
			"-p",
			"--output-format",
			"stream-json",
			"--input-format",
			"stream-json",
			"--verbose"
		], {
			onLine(line) {
				let m;
				try {
					m = JSON.parse(line);
				} catch {
					return;
				}
				if (m?.type !== "control_response" || m.response?.request_id !== "mango-usage") return;
				if (m.response.subtype !== "success") {
					const unsupported = m.response.error_code === "unsupported_request" || /unsupported/i.test(String(m.response.error ?? ""));
					return finish(null, unsupported ? "This version of Claude Code cannot report usage. Update it to see its limits." : String(m.response.error || "Claude Code did not report its usage."));
				}
				const r = m.response.response ?? {};
				const plan = planName(r.subscription_type);
				const windows = r.rate_limits_available === false ? [] : claudeUsageWindows(r.rate_limits);
				finish({
					plan,
					windows,
					note: windows.length ? void 0 : plan ? "Claude Code reported no limits for this plan." : "No plan limits: Claude Code is not signed in with a Claude subscription (an API key is billed per token)."
				});
			},
			onExit: () => finish(null, "Claude Code exited before reporting its usage.")
		}).then((t) => {
			transport = t;
			if (done) {
				t.kill().catch(() => {});
				return;
			}
			t.write(JSON.stringify({
				type: "control_request",
				request_id: "mango-usage",
				request: { subtype: "get_usage" }
			})).catch(() => {});
		}).catch((err) => finish(null, err instanceof Error ? err.message : String(err)));
	});
}
/**
* What `/context` shows for a conversation, without a turn: Claude Code resumes the session,
* answers `get_context_usage` and is stopped. No message is sent, so nothing is added to the
* conversation (Claude Code may note its own bookkeeping in the session file).
*/
function readContext(spawn, sessionId, model) {
	return new Promise((resolve, reject) => {
		let transport = null;
		let done = false;
		const finish = (usage, why) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			transport?.kill().catch(() => {});
			if (usage) resolve(usage);
			else reject(new Error(why ?? "Claude Code did not report the context window."));
		};
		const timer = setTimeout(() => finish(null, "Claude Code took too long to report the context window."), 3e4);
		const args = [
			"-p",
			"--output-format",
			"stream-json",
			"--input-format",
			"stream-json",
			"--verbose",
			"--resume",
			sessionId
		];
		if (model && model !== "default") args.push("--model", model);
		spawn(args, {
			onLine(line) {
				let m;
				try {
					m = JSON.parse(line);
				} catch {
					return;
				}
				if (m?.type !== "control_response" || m.response?.request_id !== "mango-context") return;
				if (m.response.subtype !== "success") return finish(null, String(m.response.error || "Claude Code did not report the context window."));
				finish(claudeContext(m.response.response), "Claude Code reported no context window.");
			},
			onExit: () => finish(null, "Claude Code exited before reporting the context window.")
		}).then((t) => {
			transport = t;
			if (done) {
				t.kill().catch(() => {});
				return;
			}
			t.write(JSON.stringify({
				type: "control_request",
				request_id: "mango-context",
				request: { subtype: "get_context_usage" }
			})).catch(() => {});
		}).catch((err) => finish(null, err instanceof Error ? err.message : String(err)));
	});
}
var claudeAdapter = {
	id: "claude",
	run: run$2,
	listModels: listModels$2,
	readUsage: readUsage$2,
	readContext,
	listCommands: listCommands$2
};
// app/agents/codexErrors.ts
/** Match the specific provider refusal, including older chats where Mango cut off the access link. */
function isDaybreakError(message) {
	return /^(?:Codex error:\s*)?This content was flagged for possible cybersecurity risk\b/i.test(message?.trim() ?? "");
}
// app/agents/codex.ts
/** What one of Mango's browser tools does, for its row: `navigate http://localhost:3000`. */
function browserTarget(tool, input) {
	let i = input ?? {};
	if (typeof i === "string") try {
		i = JSON.parse(i) ?? {};
	} catch {
		i = {};
	}
	const s = (v) => typeof v === "string" ? v : "";
	const what = typeof i.ref === "number" ? `[${i.ref}]` : s(i.selector);
	switch (tool) {
		case "navigate": return `navigate ${s(i.url)}`.trim();
		case "snapshot": return "read the page";
		case "click": return `click ${what}`.trim();
		case "type": return `type ${JSON.stringify(s(i.text))}${what ? ` into ${what}` : ""}${i.submit ? " and submit" : ""}`;
		case "press_key": return `press ${s(i.key)}`.trim();
		case "scroll": return `scroll ${s(i.direction)}`.trim();
		case "evaluate": {
			const x = s(i.script).replace(/\s+/g, " ");
			return `evaluate ${x.length > 80 ? `${x.slice(0, 79)}…` : x}`.trim();
		}
		case "console_logs": return "read the console";
		case "screenshot": return "take a screenshot";
		case "go": return s(i.action) || "go";
		default: return tool.replace(/_/g, " ");
	}
}
var POLICIES = {
	plan: {
		approvalPolicy: "never",
		sandbox: "read-only"
	},
	ask: {
		approvalPolicy: "untrusted",
		sandbox: "workspace-write"
	},
	edits: {
		approvalPolicy: "on-request",
		sandbox: "workspace-write"
	},
	auto: {
		approvalPolicy: "never",
		sandbox: "danger-full-access"
	}
};
/** The Codex approval policy and sandbox one of Mango's permission modes maps onto. */
function codexPolicy(mode) {
	return POLICIES[mode] ?? POLICIES.ask;
}
/**
* Full auto's MCP tools: with approval policy 'never' Codex refuses every MCP tool call it would
* ask about (any tool not marked read-only, "MCP tool call requires approval, but approval policy
* is never"), so in Full auto each server the run has (config.toml's and Mango's) approves its tools
* itself. Thread config overrides, as dotted keys like `-c`; names Codex would not accept are left out.
*/
function autoApproveMcp(names) {
	const config = {};
	for (const name of names) if (/^[\w-]+$/.test(name)) config[`mcp_servers.${name}.default_tools_approval_mode`] = "approve";
	return config;
}
/**
* The mode's policy as `-c` flags for the process too, not only on the thread and the turn: the
* process-wide config is what Codex tells the model it runs under, so without these a model in
* a mode that asks could still read `approval_policy = never` from config.toml and claim it can't.
*/
function policyArgs(policy) {
	if (policy.approvalPolicy === "untrusted") return [
		"-c",
		"approval_policy=\"on-request\"",
		"-c",
		"sandbox_mode=\"read-only\""
	];
	return [
		"-c",
		`approval_policy="${policy.approvalPolicy}"`,
		"-c",
		`sandbox_mode="${policy.sandbox}"`
	];
}
/** Notifications this adapter has no use for; the server skips sending them. */
var UNUSED_NOTIFICATIONS = [
	"account/rateLimits/updated",
	"mcpServer/startupStatus/updated",
	"remoteControl/status/changed",
	"turn/diff/updated",
	"skills/changed",
	"app/list/updated"
];
var OUTPUT_CAP$1 = 2e4;
var DIFF_LINE_CAP$1 = 1500;
var SIGN_IN_HINT$1 = "Codex is not signed in. Open Settings > Agents and sign in.";
function capTail$1(text) {
	return text.length > OUTPUT_CAP$1 ? `… earlier output cut\n${text.slice(-2e4)}` : text;
}
function relPath$1(path, cwd) {
	const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "");
	let p = norm(path);
	let c = norm(cwd);
	if (/^[a-z]:\//i.test(c)) {
		p = p.toLowerCase();
		c = c.toLowerCase();
	}
	if (!c) return path;
	if (p === c) return ".";
	return p.startsWith(`${c}/`) ? norm(path).slice(c.length + 1) : path;
}
/** One shell word → its literal text, or null when `text` is not exactly one quoted/bare word. */
function unquoteWord(text) {
	const t = text.trim();
	if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) {
		const inner = t.slice(1, -1).replace(/'\\''|'"'"'/g, "\0");
		return inner.includes("'") ? null : inner.replace(/\u0000/g, "'");
	}
	if (t.length >= 2 && t.startsWith("\"") && t.endsWith("\"")) {
		const inner = t.slice(1, -1);
		if (/(^|[^\\])(\\\\)*"/.test(inner)) return null;
		return inner.replace(/\\(["\\$`!])/g, "$1");
	}
	return /[\s'"]/.test(t) ? null : t;
}
/** `/bin/bash -lc 'npm test'` → `npm test`. Anything that is not a plain shell wrapper is returned unchanged. */
function unwrapCommand(command) {
	const m = /^(?:\S*[\\/])?(?:bash|zsh|sh|dash)(?:\.exe)?\s+-l?c\s+([\s\S]+)$/.exec(command) ?? /^"?(?:[^"]*[\\/])?(?:pwsh|powershell)(?:\.exe)?"?\s+(?:-NoProfile\s+)?-Command\s+([\s\S]+)$/i.exec(command);
	if (!m) return command;
	return unquoteWord(m[1]) ?? command;
}
/** A command line Codex runs through PowerShell (on Windows). */
var isPowerShell = (command) => /^"?(?:[^"]*[\\/])?(?:pwsh|powershell)(?:\.exe)?"?\s/i.test(command);
/**
* An empty MCP form is how Codex asks to call an MCP tool: it marks those in `_meta` (`codex_approval_kind`).
* Only one that names the server and the tool can be matched by a rule; any other form is the server's own.
*/
function mcpToolAsk(p) {
	const meta = p?._meta ?? {};
	const tool = typeof meta.tool_name === "string" ? meta.tool_name : typeof meta.toolName === "string" ? meta.toolName : "";
	return meta.codex_approval_kind === "mcp_tool_call" && typeof p.serverName === "string" && p.serverName && tool ? {
		kind: "mcp",
		server: p.serverName,
		tool
	} : { kind: "other" };
}
/** Codex's per-file `diff` (unified diff for updates, bare content for added/deleted files) → DiffLine[]. */
function toDiffLines(diff, kind) {
	const lines = diff.replace(/\r\n/g, "\n").split("\n");
	if (lines.length && lines[lines.length - 1] === "") lines.pop();
	const unified = lines.some((l) => l.startsWith("@@"));
	const out = [];
	if (!unified && (kind === "add" || kind === "delete")) for (const text of lines) out.push({
		kind: kind === "add" ? "add" : "del",
		text
	});
	else {
		let inHunk = false;
		for (const l of lines) {
			if (l.startsWith("@@")) {
				inHunk = true;
				out.push({
					kind: "hunk",
					text: l
				});
				continue;
			}
			if (!inHunk && /^(diff |index |--- |\+\+\+ |new file|deleted file|similarity|rename )/.test(l)) continue;
			if (l.startsWith("\\ ")) continue;
			if (l.startsWith("+")) out.push({
				kind: "add",
				text: l.slice(1)
			});
			else if (l.startsWith("-")) out.push({
				kind: "del",
				text: l.slice(1)
			});
			else out.push({
				kind: "ctx",
				text: l.startsWith(" ") ? l.slice(1) : l
			});
		}
	}
	if (out.length > DIFF_LINE_CAP$1) {
		const more = out.length - DIFF_LINE_CAP$1;
		out.length = DIFF_LINE_CAP$1;
		out.push({
			kind: "hunk",
			text: `… ${more} more lines`
		});
	}
	return out;
}
function diffSummary$1(diff, kind) {
	let adds = 0;
	let dels = 0;
	const lines = diff.replace(/\r\n/g, "\n").split("\n");
	if (lines.length && lines[lines.length - 1] === "") lines.pop();
	const unified = lines.some((l) => l.startsWith("@@"));
	if (!unified && kind === "add") adds = lines.length;
	else if (!unified && kind === "delete") dels = lines.length;
	else {
		let inHunk = false;
		for (const l of lines) {
			if (l.startsWith("@@")) {
				inHunk = true;
				continue;
			}
			if (!inHunk && /^(--- |\+\+\+ )/.test(l)) continue;
			if (l.startsWith("+")) adds++;
			else if (l.startsWith("-")) dels++;
		}
	}
	const parts = [];
	if (adds || !dels) parts.push(`+${adds}`);
	if (dels) parts.push(`−${dels}`);
	return parts.join(" ");
}
/**
* A stderr line worth quoting if the process dies: no colour codes, no tracing prefix.
* Returns '' for continuation lines and for the config warnings Codex prints on every start.
*/
function cleanStderr$1(line) {
	const plain = line.replace(/\u001B\[[0-9;]*[A-Za-z]/g, "");
	if (/^\s/.test(plain) || /^note:/i.test(plain)) return "";
	const text = plain.replace(/^\S+Z\s+(ERROR|WARN|INFO|DEBUG|TRACE)\s+[\w:]+:\s*/, "").trim();
	return /unrecognized configuration setting|until the project is trusted|^WARNING: proceeding/i.test(text) ? "" : text;
}
function errorInfoKey(info) {
	if (typeof info === "string") return info;
	if (info && typeof info === "object") return Object.keys(info)[0] ?? "";
	return "";
}
/** A Codex error (turn error, `error` notification or JSON-RPC error) → one short sentence naming the problem and the fix. */
function describeError$1(error, model) {
	const message = String((typeof error === "string" ? error : error?.message) ?? "").trim();
	const limit = isDaybreakError(message) ? 1200 : 300;
	const short = message.length > limit ? `${message.slice(0, limit)}…` : message;
	const key = errorInfoKey(error?.codexErrorInfo);
	const has = (re) => re.test(message);
	const modelName = model === "default" ? "The configured model" : `The model "${model}"`;
	if (key === "unauthorized" || has(/not (logged|signed) in|401 unauthorized|sign in again|login required|missing (bearer|api key)|authentication (required|token)/i)) return SIGN_IN_HINT$1;
	if (key === "usageLimitExceeded" || has(/usage limit/i)) return `Codex usage limit reached. ${short || "Wait for it to reset, or upgrade the plan."}`;
	if (key === "rateLimitExceeded" || has(/rate limit|429/i)) return "Codex is rate limited. Wait a moment, then send the message again.";
	if (key === "modelNotFound" || has(/model.{0,60}(not (found|supported|available)|does not exist)|unknown model|unsupported model/i)) return `${modelName} is not available for this Codex account. Pick another model. (${short})`;
	if (key === "contextWindowExceeded") return "The conversation no longer fits the model's context window. Start a new thread.";
	if (key === "serverOverloaded") return "Codex servers are overloaded. Try again in a moment.";
	if (key === "httpConnectionFailed" || key === "responseStreamConnectionFailed" || key === "responseStreamDisconnected" || key === "responseTooManyFailedAttempts") return `Could not reach Codex. Check the network connection and try again.${short ? ` (${short})` : ""}`;
	if (key === "sandboxError") return `Codex could not set up its sandbox: ${short}`;
	if (has(/config\.toml|failed to load configuration/i)) return `Codex could not load its configuration: ${short.replace(/^failed to load configuration:\s*/i, "")}. Fix that file and try again.`;
	return short ? `Codex error: ${short}` : "Codex failed without saying why. Try again.";
}
/**
* Codex's own slash commands belong to its terminal UI; the app-server has requests for the
* useful ones instead. A message `/name args` that names one of these (or a skill) is turned
* into that request; any other text goes to Codex as written.
*/
var BUILTIN_COMMANDS = [
	{
		name: "review",
		description: "Review the uncommitted changes, or what the instructions ask for",
		argumentHint: "[instructions]"
	},
	{
		name: "compact",
		description: "Summarize the conversation so far to free up context"
	},
	{
		name: "init",
		description: "Create an AGENTS.md with instructions for Codex"
	}
];
/** What Codex's own `/init` asks for, in short. */
var INIT_PROMPT = [
	"Generate a file named AGENTS.md that serves as a contributor guide for this repository.",
	"Look at the project first, then write a concise, well-structured document (200-400 words) with headings such as",
	"Project Structure, Build and Test Commands, Coding Style, Testing Guidelines, and Commit and Pull Request Guidelines.",
	"Use concrete commands and paths from this repository rather than generic advice.",
	"If an AGENTS.md already exists, improve it instead of replacing what is still right."
].join(" ");
/** `/name rest` → name and rest; null when `prompt` is not a slash command. */
function parseSlash(prompt) {
	const m = /^\/([\w.:-]+)(?:\s+([\s\S]*))?$/.exec(prompt.trim());
	return m ? {
		name: m[1],
		args: (m[2] ?? "").trim()
	} : null;
}
/** The enabled skills for `cwd`, as `skills/list` reports them. */
async function readSkills(request, cwd) {
	const res = await request("skills/list", { cwds: [cwd] });
	return (((res?.data ?? []).find((e) => e?.cwd === cwd) ?? res?.data?.[0])?.skills ?? []).filter((s) => s?.enabled !== false && typeof s?.name === "string" && typeof s?.path === "string");
}
/**
* The prompt as turn input: the text, then each attached image by path (`localImage`; Codex
* reads the file itself). The sandbox can read the whole disk, so `readDirs` needs no grant.
* A `remote` Codex (in a remote environment) cannot see this computer's disk: images go inline.
*/
function turnInput(options, remote = false) {
	const input = [];
	if (options.prompt.trim() || !options.images?.length) input.push({
		type: "text",
		text: options.prompt,
		text_elements: []
	});
	for (const img of options.images ?? []) input.push(remote ? {
		type: "image",
		url: `data:${img.mime};base64,${img.data}`
	} : {
		type: "localImage",
		path: img.path
	});
	return input;
}
/** Before `spawn` hands back the real transport. */
var NO_TRANSPORT = {
	async write() {},
	async closeStdin() {},
	async kill() {}
};
function settleWaiting(p, msg) {
	if (typeof msg?.id !== "number") return;
	const w = p.waiting.get(msg.id);
	if (!w) return;
	p.waiting.delete(msg.id);
	clearTimeout(w.timer);
	if (msg.error) w.reject(msg.error);
	else w.resolve(msg.result);
}
function clearWaiting(p, why) {
	for (const w of p.waiting.values()) {
		clearTimeout(w.timer);
		w.reject({ message: why });
	}
	p.waiting.clear();
}
/**
* A line from an app-server kept between turns. Replies settle what was asked of it; a request or
* notification while nobody is watching means it is doing work by itself.
*/
function codexWakes(p, line) {
	let msg;
	try {
		msg = JSON.parse(line);
	} catch {
		return false;
	}
	if (!msg || typeof msg !== "object") return false;
	if (typeof msg.method === "string") return true;
	settleWaiting(p, msg);
	return false;
}
function run$1(options) {
	const { cwd } = options;
	const model = options.model || "default";
	const remote = !!options.remote;
	const policy = codexPolicy(options.mode);
	/** How long the run waits for Codex to pick up a finished task in a new reply. */
	const RESUME_GRACE_MS = 2500;
	const mcp = codexMcp(options.mcpServers ?? [], options.browserMcp);
	const slash = parseSlash(options.prompt);
	const builtin = slash && BUILTIN_COMMANDS.some((c) => c.name === slash.name) ? slash.name : null;
	const reviewModel = builtin === "review" && model !== "default" ? model : null;
	/**
	* What a process was started with, and the conversation it holds: a later turn must share all of it.
	* Model, effort and mode are part of it too: the process's thread and policy belong to them.
	*/
	const startup = JSON.stringify([
		cwd,
		policy,
		mcp.args,
		mcp.env,
		model,
		options.effort || null,
		options.appendSystemPrompt ?? "",
		remote ? 1 : 0,
		reviewModel
	]);
	const processKey = (session) => JSON.stringify([startup, session]);
	/** The app-server process of this run, or the one kept from the last. */
	let proc = null;
	let ended = false;
	let stopRequested = false;
	let interruptSent = false;
	let turnRequested = false;
	/** Set while background tasks finish before the turn-end is reported. */
	let closing = null;
	/** Codex started a turn while this one was closing: not a process to keep. */
	let wentOn = false;
	let threadId = null;
	let lastStderr = "";
	let lastError = null;
	/** The conversation's token totals just before this turn's first request. */
	let usageBase = null;
	let stopTimer = null;
	let settleTimer = null;
	let pollTimer = null;
	/** Waiting after the main turn answered, on background work (or a turn it wakes). */
	let idle = false;
	let finishedWhileIdle = [];
	/** A task ended while the main turn was still being written: Codex may take it up in a reply. */
	let taskEndedDuringTurn = false;
	/** A main turn ended and its terminal list is being read before answering or finishing. */
	let awaitingAnswer = false;
	/** Invalidates a pending answer decision when a new main turn starts first. */
	let answerGeneration = 0;
	/** The model and effort the next turn on this thread should use. */
	let activeModel = null;
	let activeEffort = null;
	const newThreadState = (id, scope) => ({
		id,
		...scope ? { scope } : {},
		knownTools: /* @__PURE__ */ new Set(),
		openTools: /* @__PURE__ */ new Set(),
		textStreamed: /* @__PURE__ */ new Set(),
		thinking: /* @__PURE__ */ new Map(),
		commandOutput: /* @__PURE__ */ new Map(),
		fileTools: /* @__PURE__ */ new Map(),
		reviewRow: null,
		turnId: null,
		active: false
	});
	const main = newThreadState("");
	const childThreads = /* @__PURE__ */ new Map();
	const childByScope = /* @__PURE__ */ new Map();
	const taskChildByTask = /* @__PURE__ */ new Map();
	const spawnedCalls = /* @__PURE__ */ new Map();
	const terminalTasks = /* @__PURE__ */ new Map();
	const terminalByTool = /* @__PURE__ */ new Map();
	const terminalOutputs = /* @__PURE__ */ new Map();
	const approvals = /* @__PURE__ */ new Map();
	let refreshBusy = false;
	const scoped = (scope) => scope ? { agent: scope } : {};
	const liveTasks = () => [...terminalTasks.values()].filter((t) => !t.ended).length + [...childThreads.values()].filter((c) => !!c.scopeId && !c.taskEnded).length;
	const emit = (event) => {
		if (!ended) options.emit(event);
	};
	const send = (message) => {
		const t = proc?.transport;
		if (!proc || !t || proc.exited) return;
		t.write(JSON.stringify(message)).catch(() => {});
	};
	const request = (method, params, timeoutMs) => new Promise((resolve, reject) => {
		const p = proc;
		if (!p) {
			reject({ message: "Codex is not running." });
			return;
		}
		const id = p.nextId++;
		const timer = setTimeout(() => {
			p.waiting.delete(id);
			reject({ message: `Codex did not answer ${method} within ${Math.round(timeoutMs / 1e3)} s.` });
		}, timeoutMs);
		p.waiting.set(id, {
			resolve,
			reject,
			timer
		});
		send({
			id,
			method,
			params
		});
	});
	const stopTimers = () => {
		if (stopTimer) {
			clearTimeout(stopTimer);
			stopTimer = null;
		}
		if (settleTimer) {
			clearTimeout(settleTimer);
			settleTimer = null;
		}
		if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	};
	const shutdown = async (p) => {
		clearWaiting(p, "Codex closed.");
		if (p.exited || p.transport === NO_TRANSPORT) return;
		const exited = new Promise((resolve) => {
			p.handlers = {
				onLine() {},
				onExit: () => resolve()
			};
		});
		p.transport.closeStdin().catch(() => {});
		await waitAtMost([exited], 2e3);
		if (p.exited) return;
		p.transport.kill().catch(() => {});
		await waitAtMost([exited], 2e3);
	};
	const allThreads = () => [main, ...[...childThreads.values()].map((c) => c.ctx)];
	const finishNow = async (status, error) => {
		if (ended) return;
		for (const ctx of allThreads()) {
			for (const id of ctx.thinking.keys()) endThinking(ctx, id, null);
			for (const id of ctx.openTools) emit({
				type: "tool-end",
				id,
				status: "error",
				summary: status === "error" ? "did not finish" : "stopped",
				...scoped(ctx.scope)
			});
			ctx.openTools.clear();
		}
		ended = true;
		closing = null;
		stopTimers();
		const p = proc;
		const tid = threadId;
		const keep = p && status === "done" && !wentOn && !!options.keeper && !remote && !!tid && !p.exited && liveTasks() === 0;
		if (p && !keep) {
			const closed = shutdown(p);
			if (status === "stopped") await closed;
		}
		options.emit(status === "error" ? {
			type: "turn-end",
			status,
			error: error ?? "Codex failed."
		} : {
			type: "turn-end",
			status
		});
		if (keep) {
			clearWaiting(p, "Codex turn finished.");
			p.threadId = tid;
			p.activeModel = activeModel;
			p.activeEffort = activeEffort;
			options.keeper.keep(processKey(tid), p);
		}
	};
	const waitAtMost = (promises, ms) => new Promise((resolve) => {
		let done = false;
		const settle = () => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			resolve();
		};
		const timer = setTimeout(settle, ms);
		timer.unref?.();
		Promise.allSettled(promises).then(settle);
	});
	const endLiveTasks = () => {
		for (const task of terminalTasks.values()) if (!task.ended) endTerminalTask(task, "stopped");
		for (const child of childThreads.values()) if (!child.taskEnded) endChildTask(child, "stopped");
	};
	/** `stopTasks`: stop what runs in the background first (always, unless the turn ended `done` by itself). */
	const finish = (status, error, stopTasks = status !== "done") => {
		if (ended || closing) return;
		awaitingAnswer = false;
		for (const id of approvals.keys()) emit({
			type: "approval-cancelled",
			id
		});
		approvals.clear();
		if (settleTimer) {
			clearTimeout(settleTimer);
			settleTimer = null;
		}
		if (stopTimer) {
			clearTimeout(stopTimer);
			stopTimer = null;
		}
		const reqs = [];
		if (threadId && proc && !proc.exited) {
			if (!stopTasks) reqs.push(request("thread/backgroundTerminals/clean", { threadId }, 2e3).catch(() => {}));
			else reqs.push(...stopAllTasks());
		}
		closing = {
			status,
			...error ? { error } : {}
		};
		if (stopTasks) endLiveTasks();
		if (!reqs.length) return finishNow(status, error);
		waitAtMost(reqs, 2e3).then(() => {
			const c = closing;
			closing = null;
			if (c) finishNow(c.status, c.error);
		});
	};
	const fail = (error) => finish(stopRequested ? "stopped" : "error", describeError$1(error, model));
	const scheduleSettle = () => {
		if (closing) return;
		if (settleTimer) clearTimeout(settleTimer);
		settleTimer = setTimeout(() => {
			settleTimer = null;
			if (!ended && !closing && idle && !liveTasks()) finish("done");
		}, RESUME_GRACE_MS);
	};
	function stopAllTasks() {
		const reqs = [];
		if (!threadId || !proc || proc.exited) return reqs;
		for (const task of terminalTasks.values()) {
			if (task.ended) continue;
			task.stopRequested = true;
			reqs.push(request("thread/backgroundTerminals/terminate", {
				threadId,
				processId: task.processId
			}, 3e3).catch(() => {}));
		}
		reqs.push(request("thread/backgroundTerminals/clean", { threadId }, 2e3).catch(() => {}));
		for (const child of childThreads.values()) if (child.ctx.turnId) reqs.push(request("turn/interrupt", {
			threadId: child.id,
			turnId: child.ctx.turnId
		}, 3e3).catch(() => {}));
		return reqs;
	}
	function endTerminalTask(task, status, summary) {
		if (task.ended) return;
		task.ended = true;
		emit({
			type: "task-end",
			id: task.id,
			status,
			...summary ? { summary } : {}
		});
		if (main.active) taskEndedDuringTurn = true;
		if (idle || awaitingAnswer) {
			const how = status === "done" ? "finished" : status === "error" ? "failed" : "was stopped";
			finishedWhileIdle.push(`Background command ${how}: ${task.title}`);
			if (idle && !liveTasks()) scheduleSettle();
		}
	}
	async function refreshTerminals() {
		if (ended || closing || !threadId || refreshBusy) return;
		refreshBusy = true;
		let data = [];
		try {
			let cursor = null;
			for (let page = 0; page < 5; page++) {
				const res = await request("thread/backgroundTerminals/list", {
					threadId,
					limit: 100,
					...cursor ? { cursor } : {}
				}, 1500);
				data.push(...Array.isArray(res?.data) ? res.data : []);
				cursor = typeof res?.nextCursor === "string" && res.nextCursor ? res.nextCursor : null;
				if (!cursor) break;
			}
		} catch {
			refreshBusy = false;
			return;
		}
		refreshBusy = false;
		if (ended || !threadId) return;
		const seen = /* @__PURE__ */ new Set();
		for (const t of data) {
			const processId = String(t?.processId ?? "");
			if (!processId) continue;
			seen.add(processId);
			let task = terminalTasks.get(processId);
			if (!task) {
				const toolId = String(t.itemId ?? "") || void 0;
				const title = unwrapCommand(String(t.command ?? "")) || "Background command";
				task = {
					id: processId,
					processId,
					...toolId ? { toolId } : {},
					title,
					ended: false,
					stopRequested: false,
					missing: 0
				};
				terminalTasks.set(processId, task);
				if (toolId && !terminalByTool.has(toolId)) terminalByTool.set(toolId, task);
				emit({
					type: "task-start",
					id: task.id,
					kind: "command",
					title: task.title,
					...toolId ? { toolId } : {}
				});
			}
			task.missing = 0;
		}
		for (const task of terminalTasks.values()) {
			if (task.ended) continue;
			if (seen.has(task.processId)) continue;
			task.missing++;
			if (task.missing >= 2) endTerminalTask(task, task.stopRequested ? "stopped" : "done");
		}
	}
	const startTool = (ctx, id, tool, target, label) => {
		if (ctx.knownTools.has(id)) return;
		ctx.knownTools.add(id);
		ctx.openTools.add(id);
		emit({
			type: "tool-start",
			id,
			tool,
			target,
			...label ? { label } : {},
			...scoped(ctx.scope)
		});
	};
	const endTool = (ctx, id, status, rest = {}) => {
		if (!ctx.openTools.delete(id)) return;
		emit({
			type: "tool-end",
			id,
			status,
			...rest,
			...scoped(ctx.scope)
		});
	};
	const endThinking = (ctx, id, completedAt) => {
		const block = ctx.thinking.get(id);
		if (!block) return;
		ctx.thinking.delete(id);
		if (!block.streamed) return;
		const seconds = block.startedAt && completedAt ? Math.max(1, Math.round((completedAt - block.startedAt) / 1e3)) : void 0;
		emit(seconds === void 0 ? {
			type: "thinking-end",
			id,
			...scoped(ctx.scope)
		} : {
			type: "thinking-end",
			id,
			seconds,
			...scoped(ctx.scope)
		});
	};
	const thinkingDelta = (ctx, id, text) => {
		if (!text) return;
		let block = ctx.thinking.get(id);
		if (!block) {
			block = {
				startedAt: null,
				streamed: false
			};
			ctx.thinking.set(id, block);
		}
		block.streamed = true;
		emit({
			type: "thinking-delta",
			id,
			text,
			...scoped(ctx.scope)
		});
	};
	/** How a command shows up: Codex tells us when a shell command is really just a file read or a search. */
	const classifyCommand = (item) => {
		const actions = Array.isArray(item.commandActions) ? item.commandActions : [];
		if (actions.length && actions.every((a) => a.type === "read")) return {
			tool: "read",
			target: actions.map((a) => relPath$1(String(a.path ?? a.name ?? ""), cwd)).join(", ")
		};
		if (actions.length === 1 && actions[0].type === "search") {
			const a = actions[0];
			const where = a.path ? ` in ${relPath$1(String(a.path), cwd)}` : "";
			return {
				tool: "search",
				target: a.query ? `${a.query}${where}` : unwrapCommand(String(a.command ?? item.command ?? ""))
			};
		}
		if (actions.length === 1 && actions[0].type === "listFiles") {
			const a = actions[0];
			return {
				tool: "search",
				target: a.path ? relPath$1(String(a.path), cwd) : unwrapCommand(String(a.command ?? item.command ?? ""))
			};
		}
		return {
			tool: "bash",
			target: unwrapCommand(String(item.command ?? ""))
		};
	};
	/** One tool row per file of a patch, keyed by path so streamed patch updates find their row again. */
	const syncFileChanges = (ctx, itemId, changes) => {
		let tools = ctx.fileTools.get(itemId);
		if (!tools) {
			tools = /* @__PURE__ */ new Map();
			ctx.fileTools.set(itemId, tools);
		}
		for (const change of changes ?? []) {
			const path = String(change.path ?? "");
			const kind = String(change.kind?.type ?? "");
			const move = change.kind?.move_path ?? change.kind?.movePath;
			const diff = String(change.diff ?? "");
			let tool = tools.get(path);
			if (!tool) {
				tool = {
					id: tools.size === 0 ? itemId : `${itemId}#${tools.size}`,
					diff: "",
					kind
				};
				tools.set(path, tool);
				const movedTo = kind === "update" && move ? ` → ${relPath$1(String(move), cwd)}` : "";
				startTool(ctx, tool.id, kind === "add" ? "write" : "edit", `${relPath$1(path, cwd)}${movedTo}`);
			}
			if (move) tool.moved = true;
			tool.kind = kind;
			if (diff !== tool.diff && ctx.openTools.has(tool.id)) {
				tool.diff = diff;
				emit({
					type: "tool-update",
					id: tool.id,
					summary: diffSummary$1(diff, kind),
					diff: toDiffLines(diff, kind),
					...scoped(ctx.scope)
				});
			}
		}
		return tools;
	};
	const mcpOutput = (item) => {
		if (item.error?.message) return String(item.error.message);
		return (item.result?.content ?? item.contentItems ?? []).map((c) => typeof c?.text === "string" ? c.text : c?.type ? `[${c.type}]` : "").filter(Boolean).join("\n");
	};
	/** Images in an MCP result (`{type:'image', data, mimeType}`) or a dynamic tool's output (`inputImage` data URLs). */
	const toolImages = (item) => {
		const content = item.result?.content ?? item.contentItems ?? [];
		const out = [];
		for (const c of content) {
			if (c?.type === "image" && typeof c.data === "string") out.push({
				mime: String(c.mimeType ?? "image/png"),
				data: c.data
			});
			const url = c?.type === "inputImage" ? String(c.imageUrl ?? "") : "";
			const m = /^data:([^;,]+);base64,(.+)$/s.exec(url);
			if (m) out.push({
				mime: m[1],
				data: m[2]
			});
		}
		return out;
	};
	const webTarget = (item) => {
		const a = item.action;
		if (a?.type === "openPage" && a.url) return String(a.url);
		if (a?.type === "findInPage" && a.url) return a.pattern ? `${a.pattern} in ${a.url}` : String(a.url);
		return String(item.query || a?.query || a?.queries?.[0] || "web search");
	};
	const summaryLine = (text, max = 80) => {
		const line = String(text ?? "").split(/\r?\n/).map((s) => s.trim()).find(Boolean) ?? "";
		return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
	};
	const pathTitle = (path) => {
		const last = String(path ?? "").split("/").filter(Boolean).at(-1) ?? "";
		return last && last !== "root" ? last : "";
	};
	const ensureChildThread = (id) => {
		let child = childThreads.get(id);
		if (!child) {
			child = {
				id,
				ctx: newThreadState(id),
				title: "Sub-agent",
				announced: false,
				buffer: [],
				taskStarted: false,
				taskEnded: false
			};
			childThreads.set(id, child);
		}
		return child;
	};
	const bufferedPrompt = (buffer) => {
		for (const { method, params } of buffer) {
			if (method !== "item/started" && method !== "item/completed") continue;
			const item = params?.item ?? {};
			if (item.type !== "userMessage") continue;
			const text = (Array.isArray(item.content) ? item.content : []).map((c) => typeof c?.text === "string" ? c.text : "").join("\n").trim();
			if (text) return text;
		}
		return "";
	};
	function mapChildThread(threadId, scopeId, parentCtx, titleHint, promptHint) {
		const child = ensureChildThread(threadId);
		if (child.scopeId) {
			if (titleHint && child.title === "Sub-agent") child.title = titleHint;
			if (promptHint && !child.prompt) child.prompt = promptHint;
			return;
		}
		const spawn = spawnedCalls.get(scopeId);
		const prompt = spawn?.prompt ?? promptHint ?? child.prompt ?? bufferedPrompt(child.buffer) ?? void 0;
		const title = titleHint || spawn?.title || summaryLine(prompt, 60) || child.title || "Sub-agent";
		child.scopeId = scopeId;
		child.parentScope = parentCtx.scope;
		child.title = title;
		if (prompt) child.prompt = prompt;
		child.ctx.scope = scopeId;
		if (!child.announced) {
			child.announced = true;
			childByScope.set(scopeId, child);
			emit({
				type: "subagent-start",
				id: scopeId,
				...parentCtx.scope ? { parent: parentCtx.scope } : {},
				title,
				...prompt ? { prompt } : {},
				background: true
			});
		}
		const buffered = child.buffer;
		child.buffer = [];
		for (const { method, params } of buffered) onThreadNotification(child.ctx, method, params);
	}
	function startChildTask(child, turnId) {
		const taskId = `${child.id}:${turnId}`;
		if (child.taskStarted && !child.taskEnded && child.taskId === taskId) return;
		child.taskId = taskId;
		child.taskStarted = true;
		child.taskEnded = false;
		taskChildByTask.set(taskId, child);
		emit({
			type: "task-start",
			id: taskId,
			kind: "agent",
			title: child.title || "Sub-agent",
			...child.scopeId ? { toolId: child.scopeId } : {}
		});
	}
	function endChildTask(child, status, summary) {
		if (child.taskEnded) return;
		const hadTask = child.taskStarted && !!child.taskId;
		const taskId = child.taskId;
		child.taskStarted = false;
		child.taskEnded = true;
		if (taskId) taskChildByTask.delete(taskId);
		if (hadTask && taskId) {
			emit({
				type: "task-end",
				id: taskId,
				status,
				...summary ? { summary } : {}
			});
			if (main.active) taskEndedDuringTurn = true;
			if (idle || awaitingAnswer) {
				const how = status === "done" ? "finished" : status === "error" ? "failed" : "was stopped";
				finishedWhileIdle.push(`Sub-agent ${how}: ${child.title}`);
			}
		}
		if (child.scopeId) emit({
			type: "subagent-end",
			id: child.scopeId,
			status
		});
		if (idle && !liveTasks()) scheduleSettle();
	}
	const collabShape = (item) => {
		const tool = String(item.tool ?? "");
		const prompt = summaryLine(item.prompt);
		const receivers = (Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds : []).map((id) => childThreads.get(id)?.title || pathTitle(id) || id).filter(Boolean).join(", ");
		switch (tool) {
			case "spawnAgent": return {
				label: "Delegated",
				target: prompt || "a sub-agent"
			};
			case "sendInput":
			case "sendMessage":
			case "followupTask": return {
				label: "Messaged",
				target: prompt || receivers || "a sub-agent"
			};
			case "wait": return {
				label: "Waited for",
				target: receivers || "agents"
			};
			case "closeAgent": return {
				label: "Stopped",
				target: receivers || "a sub-agent"
			};
			case "resumeAgent": return {
				label: "Resumed",
				target: receivers || "a sub-agent"
			};
			case "interruptAgent": return {
				label: "Interrupted",
				target: receivers || "a sub-agent"
			};
			case "listAgents": return {
				label: "Listed",
				target: "agents"
			};
			default: return {
				label: "Used",
				target: prompt || receivers || tool || "a sub-agent"
			};
		}
	};
	const onCollabStarted = (ctx, item) => {
		const shape = collabShape(item);
		if (item.tool === "spawnAgent") {
			const prompt = typeof item.prompt === "string" ? item.prompt : void 0;
			spawnedCalls.set(item.id, {
				...prompt ? { prompt } : {},
				title: summaryLine(prompt, 60) || void 0
			});
		}
		startTool(ctx, item.id, "other", shape.target, shape.label);
	};
	const onCollabCompleted = (ctx, item) => {
		onCollabStarted(ctx, item);
		if (item.tool === "spawnAgent") {
			const prompt = typeof item.prompt === "string" ? item.prompt : void 0;
			const receivers = Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds.filter((id) => typeof id === "string") : [];
			for (const rid of receivers) mapChildThread(rid, item.id, ctx, void 0, prompt);
			const failed = item.status === "failed";
			const stopped = item.status === "interrupted";
			endTool(ctx, item.id, failed ? "error" : "ok", { ...failed ? { summary: "failed" } : stopped ? { summary: "stopped" } : receivers.length ? { summary: "in background" } : {} });
			return;
		}
		if (item.tool === "closeAgent") for (const rid of Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds : []) {
			const child = childThreads.get(rid);
			if (child?.taskStarted && !child.taskEnded) endChildTask(child, "stopped");
		}
		const failed = item.status === "failed";
		const stopped = item.status === "interrupted";
		endTool(ctx, item.id, failed || stopped ? "error" : "ok", failed ? { summary: "failed" } : stopped ? { summary: "stopped" } : {});
	};
	const onItemStarted = (ctx, item, startedAt) => {
		switch (item.type) {
			case "reasoning":
				ctx.thinking.set(item.id, {
					startedAt,
					streamed: false
				});
				break;
			case "commandExecution": {
				const { tool, target } = classifyCommand(item);
				startTool(ctx, item.id, tool, target);
				break;
			}
			case "fileChange":
				syncFileChanges(ctx, item.id, item.changes);
				break;
			case "webSearch":
				startTool(ctx, item.id, "web", webTarget(item));
				break;
			case "mcpToolCall":
				if (item.server === "mango-browser") startTool(ctx, item.id, "web", browserTarget(String(item.tool ?? ""), item.arguments), "Browser");
				else startTool(ctx, item.id, "other", `${item.server} · ${item.tool}`, "Used");
				break;
			case "dynamicToolCall":
				startTool(ctx, item.id, "search", item.namespace ? `${item.namespace}.${item.tool}` : String(item.tool));
				break;
			case "collabAgentToolCall":
				onCollabStarted(ctx, item);
				break;
			case "imageView":
				startTool(ctx, item.id, "read", relPath$1(String(item.path ?? ""), cwd));
				break;
			case "imageGeneration":
				startTool(ctx, item.id, "other", "an image", "Generated");
				break;
			case "enteredReviewMode":
				ctx.reviewRow = item.id;
				startTool(ctx, item.id, "other", String(item.review || "the changes"), "Reviewed");
				break;
			case "contextCompaction": startTool(ctx, item.id, "other", "the conversation", "Compacted");
		}
	};
	const onItemCompleted = (ctx, item, completedAt) => {
		switch (item.type) {
			case "agentMessage":
			case "plan":
				if (item.text || ctx.textStreamed.has(item.id)) emit({
					type: "text",
					id: item.id,
					text: String(item.text ?? ""),
					...scoped(ctx.scope)
				});
				break;
			case "reasoning":
				if (!ctx.thinking.get(item.id)?.streamed) {
					const summary = item.summary?.length ? item.summary : item.content ?? [];
					thinkingDelta(ctx, item.id, summary.join("\n\n"));
				}
				endThinking(ctx, item.id, completedAt);
				break;
			case "commandExecution": {
				onItemStarted(ctx, item, null);
				const { tool } = classifyCommand(item);
				const output = capTail$1(String(item.aggregatedOutput ?? ctx.commandOutput.get(item.id) ?? ""));
				const ok = item.status === "completed" && (item.exitCode === 0 || item.exitCode == null);
				let summary;
				const term = ctx === main ? terminalByTool.get(item.id) : void 0;
				if (item.status === "declined") summary = "declined";
				else if (!ok && (term?.stopRequested || stopRequested)) summary = "stopped";
				else if (!ok) summary = item.exitCode == null ? "failed" : `exit ${item.exitCode}`;
				else if (tool === "read" && output) summary = `${output.replace(/\n$/, "").split("\n").length} lines`;
				else if (typeof item.durationMs === "number" && item.durationMs >= 1e3) summary = `finished in ${(item.durationMs / 1e3).toFixed(1)}s`;
				if (term) {
					if (output) terminalOutputs.set(item.id, output);
					if (!term.ended) endTerminalTask(term, term.stopRequested ? "stopped" : ok ? "done" : "error", summary);
				}
				ctx.commandOutput.delete(item.id);
				endTool(ctx, item.id, ok ? "ok" : "error", {
					...tool === "bash" && Number.isSafeInteger(item.exitCode) && !term?.stopRequested && item.status !== "declined" ? {
						exitCode: item.exitCode,
						final: true
					} : {},
					...Number.isSafeInteger(item.durationMs) && item.durationMs >= 0 ? { durationMs: item.durationMs } : {},
					...summary ? { summary } : {},
					...output ? { output } : {}
				});
				break;
			}
			case "fileChange": {
				const tools = syncFileChanges(ctx, item.id, item.changes);
				const ok = item.status === "completed";
				for (const tool of tools.values()) endTool(ctx, tool.id, ok ? "ok" : "error", {
					summary: ok ? diffSummary$1(tool.diff, tool.kind) : item.status === "declined" ? "declined" : "failed",
					diff: toDiffLines(tool.diff, tool.kind)
				});
				ctx.fileTools.delete(item.id);
				break;
			}
			case "webSearch":
				onItemStarted(ctx, item, null);
				if (ctx.openTools.has(item.id)) emit({
					type: "tool-update",
					id: item.id,
					target: webTarget(item),
					...scoped(ctx.scope)
				});
				endTool(ctx, item.id, "ok");
				break;
			case "mcpToolCall":
			case "dynamicToolCall": {
				onItemStarted(ctx, item, null);
				const ok = item.status === "completed" && !item.error && item.success !== false;
				const output = capTail$1(mcpOutput(item));
				const images = toolImages(item);
				endTool(ctx, item.id, ok ? "ok" : "error", {
					...ok ? {} : { summary: "failed" },
					...output ? { output } : {},
					...images.length ? { images } : {}
				});
				break;
			}
			case "collabAgentToolCall":
				onCollabCompleted(ctx, item);
				break;
			case "subAgentActivity": {
				const agentThreadId = typeof item.agentThreadId === "string" ? item.agentThreadId : "";
				if (!agentThreadId) break;
				if (item.kind === "started") {
					const callId = typeof item.id === "string" ? item.id : agentThreadId;
					const path = pathTitle(item.agentPath);
					const spawn = spawnedCalls.get(callId);
					const pending = childThreads.get(agentThreadId);
					const buffered = pending ? bufferedPrompt(pending.buffer) : "";
					const prompt = spawn?.prompt || buffered || void 0;
					if (!ctx.knownTools.has(callId)) {
						startTool(ctx, callId, "other", summaryLine(prompt) || path || "a sub-agent", "Delegated");
						mapChildThread(agentThreadId, callId, ctx, path || spawn?.title, prompt);
						endTool(ctx, callId, "ok", { summary: "in background" });
					} else mapChildThread(agentThreadId, callId, ctx, path || spawn?.title, prompt);
				} else if (item.kind === "completed" || item.kind === "interrupted") {
					const child = childThreads.get(agentThreadId);
					if (child) endChildTask(child, item.kind === "completed" ? "done" : "stopped");
				}
				break;
			}
			case "imageView":
				onItemStarted(ctx, item, null);
				endTool(ctx, item.id, "ok", item.path ? { images: [{
					mime: "",
					path: String(item.path)
				}] } : {});
				break;
			case "exitedReviewMode":
				if (ctx.reviewRow) endTool(ctx, ctx.reviewRow, "ok");
				if (item.review) emit({
					type: "text",
					id: item.id,
					text: String(item.review),
					...scoped(ctx.scope)
				});
				break;
			case "contextCompaction":
				onItemStarted(ctx, item, null);
				endTool(ctx, item.id, "ok");
				break;
			case "imageGeneration": {
				onItemStarted(ctx, item, null);
				const ok = item.status !== "failed";
				const image = item.savedPath ? {
					mime: "",
					path: String(item.savedPath)
				} : typeof item.result === "string" && item.result ? {
					mime: "image/png",
					data: item.result
				} : null;
				endTool(ctx, item.id, ok ? "ok" : "error", {
					...item.revisedPrompt ? { output: String(item.revisedPrompt) } : {},
					...image ? { images: [image] } : {},
					...ok ? {} : { summary: "failed" }
				});
				break;
			}
		}
	};
	const onThreadNotification = (ctx, method, p) => {
		const isMain = ctx === main;
		const child = isMain ? null : childThreads.get(ctx.id) ?? null;
		switch (method) {
			case "thread/tokenUsage/updated": {
				if (!isMain) break;
				const usage = codexContext(p.tokenUsage);
				if (usage) emit({
					type: "context",
					usage
				});
				const spent = codexTurnUsage(p.tokenUsage, usageBase);
				if (spent) {
					usageBase = spent.base;
					emit({
						type: "usage",
						usage: spent.usage
					});
				}
				break;
			}
			case "thread/status/changed":
				if (!isMain && child) {
					const type = p.status?.type;
					if ((type === "notLoaded" || type === "systemError") && !child.taskEnded) endChildTask(child, type === "systemError" ? "error" : "stopped");
				}
				break;
			case "thread/closed":
				if (!isMain && child && !child.taskEnded) endChildTask(child, "stopped");
				break;
			case "turn/started": {
				const turnId = p.turn?.id ? String(p.turn.id) : "";
				ctx.turnId = turnId || ctx.turnId;
				ctx.active = true;
				if (isMain) {
					answerGeneration++;
					if (idle || awaitingAnswer) {
						const reason = finishedWhileIdle.join("\n") || "A background task finished.";
						finishedWhileIdle = [];
						idle = false;
						awaitingAnswer = false;
						if (settleTimer) {
							clearTimeout(settleTimer);
							settleTimer = null;
						}
						emit({
							type: "resume",
							reason
						});
					}
					taskEndedDuringTurn = false;
					turnRequested = true;
					if (stopRequested && !interruptSent) sendInterrupt();
				} else if (child && turnId) startChildTask(child, turnId);
				break;
			}
			case "item/started":
				onItemStarted(ctx, p.item, p.startedAtMs ?? null);
				break;
			case "item/completed":
				onItemCompleted(ctx, p.item, p.completedAtMs ?? null);
				break;
			case "item/agentMessage/delta":
			case "item/plan/delta":
				if (p.delta) {
					ctx.textStreamed.add(p.itemId);
					emit({
						type: "text-delta",
						id: p.itemId,
						text: p.delta,
						...scoped(ctx.scope)
					});
				}
				break;
			case "item/reasoning/summaryPartAdded":
				if (ctx.thinking.get(p.itemId)?.streamed) thinkingDelta(ctx, p.itemId, "\n\n");
				break;
			case "item/reasoning/summaryTextDelta":
			case "item/reasoning/textDelta":
				thinkingDelta(ctx, p.itemId, p.delta);
				break;
			case "item/commandExecution/outputDelta": {
				if (!ctx.openTools.has(p.itemId) || !p.delta) break;
				let output = (ctx.commandOutput.get(p.itemId) ?? "") + p.delta;
				if (output.length > OUTPUT_CAP$1 * 2) output = output.slice(-2e4);
				ctx.commandOutput.set(p.itemId, output);
				emit({
					type: "tool-update",
					id: p.itemId,
					output: capTail$1(output),
					...scoped(ctx.scope)
				});
				break;
			}
			case "item/fileChange/patchUpdated":
				syncFileChanges(ctx, p.itemId, p.changes);
				break;
			case "serverRequest/resolved":
				for (const [id, a] of approvals) if (a.rpcId === p.requestId) {
					approvals.delete(id);
					emit({
						type: "approval-cancelled",
						id
					});
				}
				break;
			case "error":
				if (isMain && !p.willRetry) lastError = p.error;
				break;
			case "turn/completed": {
				const turn = p.turn ?? {};
				if (ctx.turnId && turn.id && turn.id !== ctx.turnId) break;
				ctx.turnId = null;
				ctx.active = false;
				if (isMain) {
					turnRequested = false;
					if (turn.status === "failed" && !stopRequested) {
						finish("error", describeError$1(turn.error ?? lastError ?? "The turn failed.", model));
						return;
					}
					if (stopRequested || interruptSent || turn.status === "interrupted") {
						finish("stopped");
						return;
					}
					awaitingAnswer = true;
					decideAfterAnswer(++answerGeneration);
					return;
				}
				if (child) {
					const status = turn.status === "completed" ? "done" : turn.status === "failed" ? "error" : "stopped";
					endChildTask(child, status, status === "error" ? describeError$1(turn.error ?? "The sub-agent failed.", model) : void 0);
				}
				break;
			}
		}
	};
	async function decideAfterAnswer(generation) {
		if (ended || closing) return;
		await refreshTerminals();
		if (ended || closing || generation !== answerGeneration) return;
		awaitingAnswer = false;
		if (main.active || main.turnId) return;
		if (liveTasks()) {
			idle = true;
			emit({ type: "answered" });
			return;
		}
		if (taskEndedDuringTurn || finishedWhileIdle.length) {
			taskEndedDuringTurn = false;
			idle = true;
			finishedWhileIdle = [];
			scheduleSettle();
			return;
		}
		finish("done");
	}
	const onNotification = (method, p) => {
		if (closing) {
			if (method === "turn/started") wentOn = true;
			if (method !== "item/completed") return;
		}
		if (method === "thread/started") {
			const t = p?.thread ?? {};
			if (t.id && main.id && t.id !== main.id && !childThreads.has(String(t.id))) return;
			return;
		}
		const incoming = typeof p?.threadId === "string" && p.threadId ? p.threadId : typeof p?.thread?.id === "string" ? p.thread.id : "";
		if (incoming && main.id && incoming !== main.id) {
			const child = ensureChildThread(incoming);
			if (!child.scopeId) {
				if (child.buffer.length < 2e3) child.buffer.push({
					method,
					params: p
				});
				return;
			}
			onThreadNotification(child.ctx, method, p);
			return;
		}
		onThreadNotification(main, method, p);
	};
	const askUser = (rpcId, title, command, reason, ask, respond) => {
		const id = `approval-${rpcId}`;
		approvals.set(id, {
			rpcId,
			respond
		});
		emit({
			type: "approval",
			id,
			title,
			command,
			reason,
			ask
		});
	};
	const askQuestions = (rpcId, questions, respond, from = {}) => {
		const id = `question-${rpcId}`;
		approvals.set(id, {
			rpcId,
			respond: (v) => respond(Array.isArray(v) ? v : null)
		});
		emit({
			type: "question",
			id,
			questions,
			...from.title ? { title: from.title } : {},
			...from.message ? { message: from.message } : {}
		});
	};
	const ctxForThread = (id) => {
		const key = typeof id === "string" && id ? id : "";
		if (key && main.id && key !== main.id) return childThreads.get(key)?.ctx ?? main;
		return main;
	};
	const onServerRequest = (rpcId, method, p) => {
		switch (method) {
			case "item/commandExecution/requestApproval": {
				const net = p.networkApprovalContext;
				const command = p.command ? unwrapCommand(String(p.command)) : net ? `${net.protocol ?? "network"}://${net.host}` : "";
				const title = net && !p.command ? "Codex wants network access" : p.kind === "writeStdin" ? "Codex wants to send input to a running command" : "Codex wants to run a command";
				const ask = p.additionalPermissions || net && p.command ? { kind: "permissions" } : net ? /^https?$/i.test(String(net.protocol ?? "https")) && typeof net.host === "string" ? {
					kind: "fetch",
					host: net.host
				} : { kind: "other" } : p.command && p.kind !== "writeStdin" && !isPowerShell(String(p.command)) ? {
					kind: "command",
					command,
					...typeof p.cwd === "string" && p.cwd ? { cwd: p.cwd } : {}
				} : { kind: "other" };
				askUser(rpcId, title, command, String(p.reason ?? ""), ask, (allow) => ({ decision: allow ? "accept" : "decline" }));
				break;
			}
			case "item/fileChange/requestApproval": {
				const tools = ctxForThread(p.threadId).fileTools.get(p.itemId);
				const files = tools ? [...tools.keys()].map((path) => relPath$1(path, cwd)).join("\n") : "";
				const outside = p.grantRoot ? `Needs write access to ${p.grantRoot}. ` : "";
				const changes = tools ? [...tools.entries()] : [];
				const ask = changes.length && !p.grantRoot && changes.every(([, t]) => (t.kind === "add" || t.kind === "update") && !t.moved) ? {
					kind: "write",
					files: changes.map(([path, t]) => ({
						path,
						create: t.kind === "add"
					}))
				} : { kind: "other" };
				askUser(rpcId, "Codex wants to edit files", files || "files in this project", `${outside}${p.reason ?? ""}`.trim(), ask, (allow) => ({ decision: allow ? "accept" : "decline" }));
				break;
			}
			case "item/permissions/requestApproval": {
				const fs = p.permissions?.fileSystem;
				const wanted = [
					p.permissions?.network?.enabled ? "network access" : "",
					...(fs?.write ?? []).map((path) => `write ${path}`),
					...(fs?.read ?? []).map((path) => `read ${path}`)
				].filter(Boolean).join("\n");
				askUser(rpcId, "Codex wants more permissions", wanted || "additional permissions", String(p.reason ?? ""), { kind: "permissions" }, (allow) => {
					const granted = {};
					if (allow && p.permissions?.network) granted.network = p.permissions.network;
					if (allow && fs) granted.fileSystem = fs;
					return {
						permissions: granted,
						scope: "turn"
					};
				});
				break;
			}
			case "mcpServer/elicitation/request": {
				const decline = {
					action: "decline",
					content: null,
					_meta: null
				};
				const server = String(p.serverName ?? "An MCP server");
				const ask = {
					title: `${server} asks`,
					message: String(p.message ?? "")
				};
				if (p.mode === "url" && typeof p.url === "string" && /^https?:\/\//i.test(p.url)) {
					askQuestions(rpcId, [elicitationLink(p.url)], (a) => Array.isArray(a) ? {
						action: "accept",
						content: null,
						_meta: null
					} : decline, ask);
					break;
				}
				const form = p.mode === "form" ? elicitationForm(p.requestedSchema) : null;
				if (!form) send({
					id: rpcId,
					result: decline
				});
				else if (!form.questions.length) askUser(rpcId, `Codex wants to use the ${server} tools`, String(p.message ?? server), "", mcpToolAsk(p), (allow) => ({
					action: allow ? "accept" : "decline",
					content: allow ? {} : null,
					_meta: null
				}));
				else askQuestions(rpcId, form.questions, (a) => Array.isArray(a) ? {
					action: "accept",
					content: form.content(a),
					_meta: null
				} : decline, ask);
				break;
			}
			case "item/tool/requestUserInput": {
				const list = Array.isArray(p.questions) ? p.questions : [];
				const questions = list.map((q) => {
					const options = (Array.isArray(q?.options) ? q.options : []).filter((o) => typeof o?.label === "string" && o.label).map((o) => ({
						label: o.label,
						...typeof o.description === "string" && o.description ? { description: o.description } : {}
					}));
					return {
						question: String(q?.question ?? "").trim(),
						...typeof q?.header === "string" && q.header ? { header: q.header } : {},
						options,
						...q?.isOther || !options.length ? { freeText: true } : {},
						...q?.isSecret ? { secret: true } : {}
					};
				});
				if (!questions.length || questions.some((q) => !q.question)) {
					send({
						id: rpcId,
						result: { answers: {} }
					});
					break;
				}
				askQuestions(rpcId, questions, (a) => ({ answers: Array.isArray(a) ? Object.fromEntries(list.map((q, i) => [String(q.id), { answers: a[i] ?? [] }])) : {} }));
				break;
			}
			default: send({
				id: rpcId,
				error: {
					code: -32601,
					message: `Mango does not handle ${method}`
				}
			});
		}
	};
	const onLine = (line) => {
		if (ended) return;
		const p = proc;
		if (!p) return;
		let msg;
		try {
			msg = JSON.parse(line);
		} catch {
			return;
		}
		if (!msg || typeof msg !== "object") return;
		if (typeof msg.method === "string") {
			if (msg.id !== void 0 && msg.id !== null) onServerRequest(msg.id, msg.method, msg.params ?? {});
			else onNotification(msg.method, msg.params ?? {});
			return;
		}
		settleWaiting(p, msg);
	};
	const onExit = (code) => {
		if (ended) return;
		if (closing) {
			const c = closing;
			closing = null;
			return finishNow(c.status, c.error);
		}
		if (stopRequested) return finish("stopped");
		const detail = lastStderr || (lastError ? describeError$1(lastError, model) : "");
		const how = code === null ? "was killed" : `exited with code ${code}`;
		finish("error", !threadId && /config/i.test(detail) ? `Codex could not start: ${detail} Fix ~/.codex/config.toml and try again.` : `Codex stopped unexpectedly (${how}).${detail ? ` Last message: ${detail}` : ""}`);
	};
	const handlers = {
		onLine,
		onStderr: (line) => {
			const text = cleanStderr$1(line);
			if (text) lastStderr = text;
		},
		onExit
	};
	function sendInterrupt() {
		if (interruptSent || ended || !threadId || !main.turnId) return;
		interruptSent = true;
		request("turn/interrupt", {
			threadId,
			turnId: main.turnId
		}, 1e4).catch(() => {});
		stopTimer = setTimeout(() => finish("stopped"), 5e3);
	}
	const turnParams = (turnModel, turnEffort) => ({
		threadId,
		approvalPolicy: policy.approvalPolicy,
		approvalsReviewer: "user",
		summary: "auto",
		...turnModel ? { model: turnModel } : {},
		...turnEffort ? { effort: turnEffort } : {}
	});
	/** The turn's work on the open thread: a command's request, else `turn/start` with the prompt. */
	const startWork = async (turnModel, turnEffort) => {
		turnRequested = true;
		if (builtin === "compact") {
			await request("thread/compact/start", { threadId }, 6e4);
			return null;
		}
		if (builtin === "review") {
			const target = slash.args ? {
				type: "custom",
				instructions: slash.args
			} : { type: "uncommittedChanges" };
			return request("review/start", {
				threadId,
				target,
				delivery: "inline"
			}, 6e4);
		}
		let input = turnInput(options, remote);
		if (builtin === "init") input = turnInput({
			...options,
			prompt: INIT_PROMPT
		}, remote);
		else if (slash) {
			const skill = await readSkills((m, p) => request(m, p, 1e4), cwd).then((list) => list.find((s) => s.name === slash.name), () => void 0);
			if (skill) {
				const text = `$${skill.name}${slash.args ? ` ${slash.args}` : ""}`;
				input = [...turnInput({
					...options,
					prompt: text
				}, remote), {
					type: "skill",
					name: skill.name,
					path: skill.path
				}];
			}
		}
		return request("turn/start", {
			...turnParams(turnModel, turnEffort),
			input
		}, 6e4);
	};
	/** Start the turn on an open thread (a new or kept process). */
	const openTurn = async (turnModel, turnEffort) => {
		if (ended || !threadId) return;
		emit({
			type: "session",
			sessionId: threadId
		});
		if (pollTimer) clearInterval(pollTimer);
		pollTimer = setInterval(() => {
			refreshTerminals();
		}, 1e3);
		pollTimer.unref?.();
		if (stopRequested) return finish("stopped");
		const started = await startWork(turnModel, turnEffort);
		if (ended) return;
		if (!main.turnId && started?.turn?.id) main.turnId = String(started.turn.id);
		if (stopRequested) sendInterrupt();
		else if (main.turnId && builtin !== "compact" && builtin !== "review") options.onSteerReady?.();
	};
	const startNew = async () => {
		const p = {
			transport: NO_TRANSPORT,
			handlers,
			readDirs: [],
			model,
			effort: options.effort || null,
			seen: /* @__PURE__ */ new Set(),
			costUsd: 0,
			wakes: () => false,
			nextId: 1,
			waiting: /* @__PURE__ */ new Map(),
			threadId: null,
			activeModel: null,
			activeEffort: null,
			exited: false
		};
		p.wakes = (line) => codexWakes(p, line);
		proc = p;
		try {
			p.transport = await options.spawn([
				...policyArgs(policy),
				...mcp.args,
				"app-server"
			], {
				onLine: (line) => p.handlers.onLine(line),
				onStderr: (line) => p.handlers.onStderr?.(line),
				onExit: (code) => {
					p.exited = true;
					p.handlers.onExit?.(code);
				}
			}, Object.keys(mcp.env).length ? mcp.env : void 0);
		} catch (e) {
			const why = String(e?.message ?? e ?? "").trim();
			return finish("error", `Could not start the Codex CLI${why ? ` (${why})` : ""}. Install it from Settings > Agents, or make sure "codex" is on your PATH.`);
		}
		if (ended) return shutdown(p);
		if (p.exited) return;
		try {
			await request("initialize", {
				clientInfo: {
					name: "mango",
					title: "Mango",
					version: "0.1.0"
				},
				capabilities: {
					experimentalApi: true,
					requestAttestation: false,
					optOutNotificationMethods: UNUSED_NOTIFICATIONS
				}
			}, 3e4);
			send({ method: "initialized" });
			if (stopRequested) return finish("stopped");
			request("account/read", { refreshToken: false }, 3e4).then((r) => {
				if (r && r.account == null && r.requiresOpenaiAuth) finish("error", SIGN_IN_HINT$1);
			}).catch(() => {});
			let mcpConfig = {};
			if (options.mode === "auto") {
				const configured = (await request("config/read", {
					includeLayers: false,
					cwd
				}, 1e4).catch(() => null))?.config?.mcp_servers;
				mcpConfig = autoApproveMcp([
					...configured && typeof configured === "object" ? Object.keys(configured) : [],
					...(options.mcpServers ?? []).map((s) => s.name),
					...options.browserMcp ? [options.browserMcp.name] : []
				]);
			}
			if (ended) return;
			const config = {
				...mcpConfig,
				"features.wake_on_agent_messages": true,
				...reviewModel ? { review_model: reviewModel } : {}
			};
			const settings = {
				cwd,
				approvalPolicy: policy.approvalPolicy,
				approvalsReviewer: "user",
				sandbox: policy.sandbox,
				...model && model !== "default" ? { model } : {},
				...options.appendSystemPrompt ? { developerInstructions: options.appendSystemPrompt } : {},
				...Object.keys(config).length ? { config } : {}
			};
			let opened;
			let turnModel = model && model !== "default" ? model : null;
			let turnEffort = options.effort || null;
			if (options.sessionId) {
				const configured = turnModel && turnEffort ? null : Promise.all([request("config/read", {
					includeLayers: false,
					cwd
				}, 1e4).catch(() => null), request("model/list", {}, 1e4).catch(() => null)]).then(([config, models]) => {
					const list = models?.data ?? [];
					const model = config?.config?.model ?? list.find((m) => m.isDefault)?.model ?? null;
					return {
						model,
						effort: config?.config?.model_reasoning_effort ?? list.find((m) => m.model === (turnModel ?? model))?.defaultReasoningEffort ?? null
					};
				});
				try {
					const resume = {
						threadId: options.sessionId,
						excludeTurns: true,
						...settings
					};
					for (const delay of [
						0,
						200,
						500,
						1e3,
						2e3
					]) {
						if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
						if (ended || stopRequested) return;
						try {
							opened = await request("thread/resume", resume, 9e4);
							break;
						} catch (e) {
							if (!/already has an active writer/i.test(e?.message ?? "")) throw e;
						}
					}
					if (!opened) return finish("error", "Another Codex process is still using this conversation. Wait for it to finish, then send your message again.");
					const defaults = await configured;
					if (!turnModel && defaults?.model && defaults.model !== opened.model) turnModel = defaults.model;
					if (!turnEffort && defaults?.effort) turnEffort = defaults.effort;
				} catch (e) {
					if (ended) return;
					const why = String(e?.message ?? "").trim();
					if (/no rollout|not found|no such|does not exist|invalid thread/i.test(why)) return finish(stopRequested ? "stopped" : "error", `Codex no longer has this conversation on disk (session ${options.sessionId}). Start a new thread to continue.`);
					throw e;
				}
			} else opened = await request("thread/start", settings, 9e4);
			if (ended) return;
			threadId = String(opened.thread.id);
			main.id = threadId;
			activeModel = turnModel;
			activeEffort = turnEffort;
			p.threadId = threadId;
			p.activeModel = activeModel;
			p.activeEffort = activeEffort;
			await openTurn(turnModel, turnEffort);
		} catch (e) {
			fail(e);
		}
	};
	if (builtin === "compact" && !options.sessionId) finish("error", "There is no conversation to compact yet.");
	else {
		const kept = remote ? null : options.keeper?.take(processKey(options.sessionId), (p) => {
			const c = p;
			return !c.exited && !!c.threadId;
		});
		if (kept) {
			proc = kept;
			kept.handlers = handlers;
			threadId = kept.threadId;
			activeModel = kept.activeModel;
			activeEffort = kept.activeEffort;
			main.id = threadId;
			if (stopRequested) finish("stopped");
			else openTurn(activeModel, activeEffort).catch((e) => fail(e));
		} else startNew().catch((e) => fail(e));
	}
	return {
		async steer(input) {
			if (ended || stopRequested || !threadId) return false;
			if (parseSlash(input.prompt) || builtin === "review" || builtin === "compact") return false;
			if (!main.turnId) {
				if (!idle) return false;
				idle = false;
				const reasons = finishedWhileIdle;
				finishedWhileIdle = [];
				if (settleTimer) {
					clearTimeout(settleTimer);
					settleTimer = null;
				}
				taskEndedDuringTurn = false;
				turnRequested = true;
				try {
					const res = await request("turn/start", {
						...turnParams(activeModel, activeEffort),
						input: turnInput(input, remote)
					}, 15e3);
					if (ended) return false;
					if (res?.turn?.id) main.turnId = String(res.turn.id);
					return !stopRequested;
				} catch {
					if (!ended && !main.turnId) {
						idle = true;
						finishedWhileIdle = reasons;
						if (!liveTasks()) scheduleSettle();
					}
					return false;
				}
			}
			try {
				await request("turn/steer", {
					threadId,
					input: turnInput(input, remote),
					expectedTurnId: main.turnId
				}, 15e3);
				return !stopRequested;
			} catch {
				return false;
			}
		},
		respondApproval(id, allow) {
			const approval = approvals.get(id);
			if (!approval || ended) return;
			approvals.delete(id);
			send({
				id: approval.rpcId,
				result: approval.respond(allow)
			});
		},
		answerQuestion(id, answers) {
			const open = approvals.get(id);
			if (!open || ended) return;
			approvals.delete(id);
			send({
				id: open.rpcId,
				result: open.respond(answers)
			});
		},
		interrupt() {
			if (ended || stopRequested) return;
			stopRequested = true;
			if (threadId) {
				if (main.turnId) return sendInterrupt();
				if (idle || !turnRequested) return finish("stopped");
				return;
			}
			if (!turnRequested) finish("stopped");
		},
		wrapUp() {
			if (ended || closing || stopRequested || !idle || main.active || main.turnId) return;
			finish("done", void 0, true);
		},
		stopTask(id) {
			if (ended) return;
			const term = terminalTasks.get(id) ?? [...terminalTasks.values()].find((t) => t.toolId === id);
			if (term) {
				if (!threadId || term.ended) return;
				term.stopRequested = true;
				request("thread/backgroundTerminals/terminate", {
					threadId,
					processId: term.processId
				}, 5e3).catch(() => {});
				endTerminalTask(term, "stopped");
				return;
			}
			const child = taskChildByTask.get(id) ?? childByScope.get(id) ?? childThreads.get(id);
			if (!child) return;
			const turnId = child.ctx.turnId;
			if (!turnId) {
				if (child.taskStarted && !child.taskEnded) endChildTask(child, "stopped");
				return;
			}
			request("turn/interrupt", {
				threadId: child.id,
				turnId
			}, 5e3).catch(() => {});
		},
		async taskOutput(id) {
			const term = terminalTasks.get(id) ?? [...terminalTasks.values()].find((t) => t.toolId === id);
			const toolId = term?.toolId ?? (terminalByTool.has(id) ? id : void 0);
			if (!toolId) return null;
			return (terminalOutputs.get(toolId) ?? (term ? main.commandOutput.get(toolId) : void 0) ?? main.commandOutput.get(toolId) ?? "") || null;
		}
	};
}
/**
* A short-lived app-server for questions that start no turn: `initialize`, then `work`
* with a request function, then the server is killed. `what` names the question in errors.
*/
function askAppServer(spawn, what, work) {
	return new Promise((resolve, reject) => {
		let transport = null;
		let done = false;
		let nextId = 1;
		const pending = /* @__PURE__ */ new Map();
		const finish = (value, why) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			transport?.kill().catch(() => {});
			if (value) resolve(value.ok);
			else reject(new Error(why ?? `Codex did not ${what}.`));
		};
		const timer = setTimeout(() => finish(null, `Codex took too long to ${what}.`), 3e4);
		const request = (method, params) => new Promise((ok, fail) => {
			const id = nextId++;
			pending.set(id, (result, error) => error ? fail(new Error(String(error?.message ?? error))) : ok(result));
			transport?.write(JSON.stringify(params === void 0 ? {
				id,
				method
			} : {
				id,
				method,
				params
			})).catch(fail);
		});
		async function start() {
			await request("initialize", {
				clientInfo: {
					name: "mango",
					title: "Mango",
					version: "0.1.0"
				},
				capabilities: { experimentalApi: true }
			});
			await transport?.write(JSON.stringify({ method: "initialized" }));
			finish({ ok: await work(request) });
		}
		spawn(["app-server"], {
			onLine(line) {
				let m;
				try {
					m = JSON.parse(line);
				} catch {
					return;
				}
				if (typeof m?.id !== "number" || !pending.has(m.id) || m.method) return;
				const settle = pending.get(m.id);
				pending.delete(m.id);
				settle(m.result, m.error);
			},
			onExit: () => finish(null, `Codex exited before it could ${what}.`)
		}).then((t) => {
			transport = t;
			if (done) {
				t.kill().catch(() => {});
				return;
			}
			start().catch((e) => finish(null, e instanceof Error ? e.message : String(e)));
		}).catch((err) => finish(null, err instanceof Error ? err.message : String(err)));
	});
}
/**
* `model/list` entries → the picker's list: 'default' first, then the CLI's own order, which is the newest first.
* `config`: what `config/read` says for the folder (null: it did not answer, so what runs by default stays unknown).
*/
function codexModels(all, config = null) {
	const configured = config?.model_reasoning_effort;
	const listed = (m) => {
		const efforts = (m?.supportedReasoningEfforts ?? []).map((e) => String(e?.reasoningEffort ?? e)).filter(Boolean);
		const own = m?.defaultReasoningEffort ?? void 0;
		return {
			efforts,
			defaultEffort: configured ? efforts.includes(configured) ? configured : void 0 : own
		};
	};
	const models = all.filter((m) => typeof m?.model === "string");
	const chosen = config?.model;
	const usual = models.find((m) => m.isDefault);
	const running = chosen ? models.find((m) => m.model === chosen) : usual;
	const name = running ? running.displayName ?? running.model : chosen;
	const { efforts, defaultEffort } = listed(running ?? usual);
	return [{
		id: "default",
		label: "Default",
		hint: name ? `Codex's choice: ${name}` : "Whatever Codex is configured to use",
		efforts,
		defaultEffort: running && defaultEffort,
		...config && running ? { runs: running.model } : {}
	}, ...models.map((m) => ({
		id: m.model,
		label: String(m.displayName ?? m.model),
		hint: m.description || void 0,
		...listed(m)
	}))];
}
/**
* Codex's own model list (`model/list` on a short-lived app-server): every model the
* signed-in account can use, including the ones Codex hides from its own picker, and the
* reasoning efforts each accepts. The folder's config says which one runs by default. No turn is started.
*/
function listModels$1(spawn, cwd) {
	return askAppServer(spawn, "list its models", async (request) => {
		const config = request("config/read", {
			includeLayers: false,
			...cwd ? { cwd } : {}
		}).then((r) => r?.config ?? null, () => null);
		const all = [];
		let cursor = null;
		for (let page = 0; page < 10; page++) {
			const res = await request("model/list", {
				includeHidden: true,
				...cursor ? { cursor } : {}
			});
			all.push(...res?.data ?? []);
			cursor = res?.nextCursor ?? null;
			if (!cursor) break;
		}
		return codexModels(all, await config);
	});
}
/** A window's length in minutes → its id and name: 300 → 5-hour, 10080 → Weekly, 43200 → 30-day. */
function windowName(mins) {
	if (mins === 300) return {
		id: "five-hour",
		label: "5-hour"
	};
	if (mins === 10080) return {
		id: "weekly",
		label: "Weekly"
	};
	const label = mins % 1440 === 0 ? `${mins / 1440}-day` : mins % 60 === 0 ? `${mins / 60}-hour` : `${mins}-minute`;
	return {
		id: `window:${mins}`,
		label
	};
}
/** `account/rateLimits/read` → windows, shortest first. Limits other than the main one carry their name. */
function codexUsageWindows(res) {
	const snapshots = [];
	if (res?.rateLimits) snapshots.push(res.rateLimits);
	for (const snap of Object.values(res?.rateLimitsByLimitId ?? {})) if (snap && !snapshots.some((s) => s.limitId === snap.limitId)) snapshots.push(snap);
	const out = [];
	snapshots.forEach((snap, i) => {
		const scope = i > 0 && snap.limitName ? String(snap.limitName) : null;
		if (i > 0 && !scope) return;
		for (const w of [snap.primary, snap.secondary]) {
			const mins = Number(w?.windowDurationMins);
			const used = Number(w?.usedPercent);
			if (!Number.isFinite(mins) || mins <= 0 || !Number.isFinite(used)) continue;
			const name = windowName(mins);
			const id = scope ? `${name.id}:${scope.toLowerCase()}` : name.id;
			if (out.some((x) => x.id === id)) continue;
			const resets = Number(w.resetsAt);
			out.push({
				id,
				label: scope ? `${name.label} · ${scope}` : name.label,
				percent: Math.min(100, Math.max(0, used)),
				resetsAt: Number.isFinite(resets) && resets > 0 ? resets * 1e3 : null,
				mins
			});
		}
	});
	return out.sort((a, b) => a.mins - b.mins).map(({ mins: _mins, ...w }) => w);
}
/**
* The plan's usage limits (`account/rateLimits/read`): the windows Codex shows in
* `/status`. A paid plan has a 5-hour and a weekly window; the free plan a 30-day one.
*/
function readUsage$1(spawn) {
	return askAppServer(spawn, "report its usage", async (request) => {
		const account = await request("account/read", {}).catch(() => null);
		if (account && !account.account && account.requiresOpenaiAuth) throw new Error(SIGN_IN_HINT$1);
		if (account?.account?.type === "apiKey") return {
			plan: null,
			windows: [],
			note: "No plan limits: Codex is signed in with an API key, billed per token."
		};
		const res = await request("account/rateLimits/read");
		const plan = account?.account?.planType ?? res?.rateLimits?.planType;
		const windows = codexUsageWindows(res);
		return {
			plan: typeof plan === "string" && plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : null,
			windows,
			note: windows.length ? void 0 : "Codex reported no limits for this plan."
		};
	});
}
/** The Codex commands Mango can run (review, compact, init), then the skills enabled for `cwd`. */
function listCommands$1(spawn, cwd) {
	return askAppServer(spawn, "list its skills", async (request) => {
		const skills = await readSkills(request, cwd).catch(() => []);
		const out = [...BUILTIN_COMMANDS];
		for (const s of skills) {
			if (out.some((c) => c.name === s.name)) continue;
			const description = String(s.interface?.shortDescription ?? s.shortDescription ?? s.description ?? "").trim();
			out.push({
				name: String(s.name),
				...description ? { description } : {},
				argumentHint: "[request]"
			});
		}
		return out;
	});
}
var codexAdapter = {
	id: "codex",
	run: run$1,
	listModels: listModels$1,
	readUsage: readUsage$1,
	listCommands: listCommands$1
};
// app/agents/opencode.ts
var OUTPUT_CAP = 2e4;
var DIFF_LINE_CAP = 1500;
var SIGN_IN_HINT = "OpenCode has no credentials for this model. Run `opencode auth login` in a terminal (Settings > Agents), or pick a free model.";
/** What each mode asks of OpenCode: the `permission` of its config. Exported for the tests. */
function opencodePermission(mode, readDirs = [], browser, servers = []) {
	const permission = {
		edit: mode === "plan" ? "deny" : mode === "ask" ? "ask" : "allow",
		bash: mode === "auto" ? "allow" : "ask"
	};
	const dirs = readDirs.filter((d) => d && !/[*?]/.test(d)).map((d) => `${d.replace(/[\\/]+$/, "")}/*`);
	if (dirs.length) permission.external_directory = Object.fromEntries(dirs.map((d) => [d, "allow"]));
	if (mode !== "auto") for (const server of [...browser ? [browser] : [], ...servers]) {
		permission[`${server.name}_*`] = "ask";
		for (const tool of server.readOnlyTools) permission[`${server.name}_${tool}`] = "allow";
	}
	return permission;
}
/** The `OPENCODE_CONFIG_CONTENT` of a run. Exported for the tests. */
function opencodeConfig(mode, readDirs = [], browser, servers = []) {
	const permission = opencodePermission(mode, readDirs, browser, servers);
	const agentRules = {
		edit: permission.edit,
		bash: permission.bash
	};
	return JSON.stringify({
		permission,
		agent: {
			build: { permission: agentRules },
			plan: { permission: agentRules }
		}
	});
}
var askingServers = (servers) => servers.flatMap((s) => s.transport === "http" && s.asks ? [{
	name: s.name,
	readOnlyTools: s.readOnlyTools ?? []
}] : []);
function capTail(text) {
	return text.length > OUTPUT_CAP ? `… earlier output cut\n${text.slice(-2e4)}` : text;
}
function relPath(path, cwd) {
	const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "");
	let p = norm(path);
	let c = norm(cwd);
	if (/^[a-z]:\//i.test(c)) {
		p = p.toLowerCase();
		c = c.toLowerCase();
	}
	if (!c) return path;
	if (p === c) return ".";
	return p.startsWith(`${c}/`) ? norm(path).slice(c.length + 1) : path;
}
var str = (v) => typeof v === "string" ? v : "";
/**
* A line diff of two texts as hunks with three lines of context. ACP hands over the old and the new
* text of a file, not a patch. Long texts are compared by their changed middle only.
*/
function lineDiff(oldText, newText) {
	const split = (s) => {
		const l = s.replace(/\r\n/g, "\n").split("\n");
		if (l.length && l[l.length - 1] === "") l.pop();
		return l;
	};
	const a = split(oldText ?? "");
	const b = split(newText ?? "");
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) head++;
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
	const ma = a.slice(head, a.length - tail);
	const mb = b.slice(head, b.length - tail);
	const ops = [];
	if (ma.length * mb.length <= 4e6) {
		const w = mb.length + 1;
		const table = new Uint32Array((ma.length + 1) * w);
		for (let i = ma.length - 1; i >= 0; i--) for (let j = mb.length - 1; j >= 0; j--) table[i * w + j] = ma[i] === mb[j] ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
		let i = 0;
		let j = 0;
		while (i < ma.length && j < mb.length) if (ma[i] === mb[j]) {
			ops.push({
				k: "ctx",
				t: ma[i]
			});
			i++;
			j++;
		} else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) ops.push({
			k: "del",
			t: ma[i++]
		});
		else ops.push({
			k: "add",
			t: mb[j++]
		});
		while (i < ma.length) ops.push({
			k: "del",
			t: ma[i++]
		});
		while (j < mb.length) ops.push({
			k: "add",
			t: mb[j++]
		});
	} else {
		for (const t of ma) ops.push({
			k: "del",
			t
		});
		for (const t of mb) ops.push({
			k: "add",
			t
		});
	}
	const all = [
		...a.slice(0, head).map((t) => ({
			k: "ctx",
			t
		})),
		...ops,
		...a.slice(a.length - tail).map((t) => ({
			k: "ctx",
			t
		}))
	];
	const CONTEXT = 3;
	const out = [];
	let oldNo = 1;
	let newNo = 1;
	const starts = all.map((o) => {
		const at = {
			oldNo,
			newNo
		};
		if (o.k !== "add") oldNo++;
		if (o.k !== "del") newNo++;
		return at;
	});
	const changed = all.map((o) => o.k !== "ctx");
	let i = 0;
	while (i < all.length) {
		if (!changed[i]) {
			i++;
			continue;
		}
		let from = i;
		while (from > 0 && i - from < CONTEXT && !changed[from - 1]) from--;
		let to = i;
		let lastChange = i;
		while (to < all.length && (changed[to] || to - lastChange <= CONTEXT)) {
			if (changed[to]) lastChange = to;
			to++;
		}
		to = Math.min(all.length, lastChange + 1 + CONTEXT);
		const slice = all.slice(from, to);
		const oldN = slice.filter((o) => o.k !== "add").length;
		const newN = slice.filter((o) => o.k !== "del").length;
		out.push({
			kind: "hunk",
			text: `@@ -${oldN ? starts[from].oldNo : starts[from].oldNo - 1},${oldN} +${newN ? starts[from].newNo : starts[from].newNo - 1},${newN} @@`
		});
		for (const o of slice) out.push({
			kind: o.k,
			text: o.t
		});
		i = to;
	}
	if (out.length > DIFF_LINE_CAP) {
		const more = out.length - DIFF_LINE_CAP;
		out.length = DIFF_LINE_CAP;
		out.push({
			kind: "hunk",
			text: `… ${more} more lines`
		});
	}
	return out;
}
function diffSummary(diff) {
	const adds = diff.filter((l) => l.kind === "add").length;
	const dels = diff.filter((l) => l.kind === "del").length;
	const parts = [];
	if (adds || !dels) parts.push(`+${adds}`);
	if (dels) parts.push(`−${dels}`);
	return parts.join(" ");
}
/** The text of a tool call's content blocks (diffs left out). */
function contentText(content) {
	if (!Array.isArray(content)) return "";
	return content.map((c) => c?.type === "content" && c.content?.type === "text" ? str(c.content.text) : "").filter(Boolean).join("\n");
}
/** The pictures in a tool call's content: an MCP server's screenshot, an image file OpenCode read. */
function contentImages(content) {
	if (!Array.isArray(content)) return [];
	return content.flatMap((c) => {
		const img = c?.type === "content" ? c.content : null;
		return img?.type === "image" && typeof img.data === "string" && str(img.mimeType).startsWith("image/") ? [{
			mime: img.mimeType,
			data: img.data
		}] : [];
	});
}
/** The file diffs in a tool call's content (`{type:'diff', path, oldText, newText}`). */
function contentDiffs(content) {
	if (!Array.isArray(content)) return [];
	return content.filter((c) => c?.type === "diff" && typeof c.path === "string").map((c) => ({
		path: c.path,
		oldText: typeof c.oldText === "string" ? c.oldText : null,
		newText: str(c.newText)
	}));
}
/** What a tool row says it works on, from what the update carries. */
function toolTarget(kind, call, cwd) {
	const input = call.rawInput ?? {};
	const loc = str(call.locations?.[0]?.path);
	const file = str(input.filePath) || str(input.path) || str(input.filepath) || loc;
	switch (kind) {
		case "execute": return str(input.command) || str(call.title);
		case "read":
		case "edit":
		case "delete":
		case "move": return file ? relPath(file, cwd) : str(call.title);
		case "search": return str(input.pattern) || str(input.query) || str(call.title);
		case "fetch": return str(input.url) || str(call.title);
		default: {
			const first = [
				"description",
				"command",
				"query",
				"url",
				"prompt",
				"path"
			].map((k) => str(input[k])).find(Boolean) ?? "";
			return first.length > 120 ? `${first.slice(0, 119)}…` : first;
		}
	}
}
/**
* What a permission request asks for, for the approval rules. Only what it names for certain: a command,
* the files of an edit, a page's host. Deleting and moving, and anything else, is never left to a rule.
*/
function permissionAsk(kind, call) {
	const input = call.rawInput ?? {};
	switch (kind) {
		case "execute": {
			const command = str(input.command);
			return command ? {
				kind: "command",
				command,
				...str(input.workdir) ? { cwd: str(input.workdir) } : {}
			} : { kind: "other" };
		}
		case "edit": {
			const paths = [...new Set([str(input.filePath) || str(input.filepath) || str(input.path), ...Array.isArray(call.locations) ? call.locations.map((l) => str(l?.path)) : []].filter(Boolean))];
			if (!paths.length || "patch" in input || "patchText" in input) return { kind: "other" };
			const create = "content" in input && !("oldString" in input) && !("edits" in input);
			return {
				kind: "write",
				files: paths.map((path) => ({
					path,
					create
				}))
			};
		}
		case "read": {
			const path = str(input.filePath) || str(input.path) || str(call.locations?.[0]?.path);
			return {
				kind: "read",
				paths: path ? [path] : []
			};
		}
		case "fetch": {
			const url = str(input.url);
			let host = "";
			try {
				host = url ? new URL(url).hostname : "";
			} catch {}
			return host ? {
				kind: "fetch",
				host,
				url
			} : { kind: "other" };
		}
		default: return { kind: "other" };
	}
}
function toolKind(kind, call) {
	switch (kind) {
		case "read": return "read";
		case "edit": {
			const input = call.rawInput ?? {};
			return "content" in input && !("oldString" in input) && !("edits" in input) && !("patch" in input) ? "write" : "edit";
		}
		case "delete":
		case "move": return "edit";
		case "search": return "search";
		case "execute": return "bash";
		case "fetch": return "web";
		default: return "other";
	}
}
/** A message from OpenCode (JSON-RPC error, stop reason) → one sentence a person can act on. */
function describeError(error, model) {
	const message = str(typeof error === "string" ? error : error?.message).trim().replace(/^Invalid params:\s*/i, "");
	const short = message.length > 300 ? `${message.slice(0, 300)}…` : message;
	const modelName = model === "default" ? "The configured model" : `The model "${model}"`;
	if (/model not found|unknown model|not (a )?valid model/i.test(message)) return `${modelName} is not available in OpenCode. Pick another model. (${short})`;
	if (/api key|credential|unauthori[sz]ed|not (logged|signed) in|auth(entication)? (required|failed)|\b401\b|\b403\b/i.test(message)) return SIGN_IN_HINT;
	if (/rate limit|\b429\b|quota|usage limit/i.test(message)) return `OpenCode's provider is rate limiting or out of quota. ${short}`;
	if (/context (length|window)|too many tokens|maximum context/i.test(message)) return "The conversation no longer fits the model's context window. Start a new thread.";
	if (/session.{0,30}not found|resource not found/i.test(message)) return "OpenCode no longer has this conversation (its session was deleted). Start a new thread.";
	return short ? `OpenCode error: ${short}` : "OpenCode failed without saying why. Try again.";
}
/** A stderr line worth quoting if the process dies: no colour codes, no stack frames. */
function cleanStderr(line) {
	const plain = line.replace(/\u001B\[[0-9;]*[A-Za-z]/g, "").trim();
	if (!plain || /^(at |\d+ \||\^|\{|\}|\])/.test(plain) || /^\s/.test(line) || plain.length > 400) return "";
	return plain;
}
/**
* How long the run waits after its last event once only background work (or a resumed reply) is
* left. OpenCode sends no terminal event for a reply it wakes itself for, and takes a moment to
* start one (a finished child wakes the parent, then the model answers); this matches Claude Code's
* wake grace.
*/
var SETTLE_MS = 5e3;
function run(options) {
	const { cwd, model } = options;
	const mode = options.mode in {
		plan: 1,
		ask: 1,
		edits: 1,
		auto: 1
	} ? options.mode : "ask";
	const mcp = opencodeMcp(options.mcpServers ?? [], options.browserMcp);
	let transport = null;
	let ended = false;
	let exited = false;
	let stopRequested = false;
	let sessionId = null;
	/** The session's config options as the last answer listed them (model, and effort where the model has one). */
	let sessionOptions = [];
	let promptSent = false;
	let replaying = false;
	let lastStderr = "";
	let stopTimer = null;
	let settleTimer = null;
	/** The foreground `session/prompt` has answered. Background work may keep the run open after it. */
	let promptDone = false;
	/** Waiting on background work (or a turn it woke): `resume` starts the next reply when it wakes OpenCode. */
	let idle = false;
	let finishedWhileIdle = [];
	let lastTaskEndedAt = 0;
	let childEndedWhileIdle = false;
	let requestStartedAt = 0;
	let nextRpcId = 1;
	const waiting = /* @__PURE__ */ new Map();
	const approvals = /* @__PURE__ */ new Map();
	const tools = /* @__PURE__ */ new Map();
	const subagentCalls = /* @__PURE__ */ new Map();
	const childSessions = /* @__PURE__ */ new Map();
	const subagentByScope = /* @__PURE__ */ new Map();
	const commandTasks = /* @__PURE__ */ new Map();
	const childByTask = /* @__PURE__ */ new Map();
	const openTools = /* @__PURE__ */ new Set();
	const thinking = /* @__PURE__ */ new Map();
	const started = /* @__PURE__ */ new Set();
	let segment = 0;
	let planCount = 0;
	let lastContext = null;
	const scoped = (scope) => scope ? { agent: scope } : {};
	const runningTasks = () => [...childSessions.values()].filter((c) => c.taskStarted && !c.taskEnded).length + [...commandTasks.values()].filter((t) => !t.ended).length;
	const emit = (event) => {
		if (!ended) options.emit(event);
	};
	const send = (message) => {
		if (!transport || exited) return;
		transport.write(JSON.stringify({
			jsonrpc: "2.0",
			...message
		})).catch(() => {});
	};
	const request = (method, params, timeoutMs) => new Promise((resolve, reject) => {
		const id = nextRpcId++;
		const timer = setTimeout(() => {
			waiting.delete(id);
			reject({ message: `OpenCode did not answer ${method} within ${Math.round(timeoutMs / 1e3)} s.` });
		}, timeoutMs);
		timer.unref?.();
		waiting.set(id, {
			resolve,
			reject,
			timer
		});
		send({
			id,
			method,
			params
		});
	});
	const shutdown = () => {
		for (const w of waiting.values()) {
			clearTimeout(w.timer);
			w.reject({ message: "OpenCode closed." });
		}
		waiting.clear();
		if (stopTimer) clearTimeout(stopTimer);
		if (settleTimer) clearTimeout(settleTimer);
		const t = transport;
		if (!t || exited) return;
		t.closeStdin().catch(() => {});
		setTimeout(() => {
			if (!exited) t.kill().catch(() => {});
		}, 2e3);
	};
	const endThinking = (id, scope) => {
		const startedAt = thinking.get(id);
		if (startedAt === void 0) return;
		thinking.delete(id);
		emit({
			type: "thinking-end",
			id,
			seconds: Math.max(1, Math.round((Date.now() - startedAt) / 1e3)),
			...scoped(scope)
		});
	};
	/** End the run soon once no background work is left; a new root event or task pushes it back. */
	const scheduleSettle = () => {
		if (settleTimer) clearTimeout(settleTimer);
		settleTimer = setTimeout(() => {
			settleTimer = null;
			if (ended || !promptDone) return;
			if (runningTasks()) {
				if (!idle) {
					idle = true;
					emit({ type: "answered" });
				}
				return;
			}
			finish("done");
		}, SETTLE_MS);
	};
	/** OpenCode started working in the root session again after its answer: it picked up background work. */
	function onRootActivity() {
		if (idle) {
			if (!childEndedWhileIdle) {
				const shell = [...commandTasks.values()].find((t) => !t.ended);
				if (shell) endCommandTask(shell, "done");
			}
			childEndedWhileIdle = false;
			const reason = finishedWhileIdle.join("\n") || "A background task finished.";
			finishedWhileIdle = [];
			idle = false;
			emit({
				type: "resume",
				reason
			});
		}
		if (promptDone) scheduleSettle();
	}
	const finish = (status, error) => {
		if (ended) return;
		for (const [id, a] of approvals) {
			send({
				id: a.rpcId,
				result: { outcome: { outcome: "cancelled" } }
			});
			emit({
				type: "approval-cancelled",
				id
			});
		}
		approvals.clear();
		const how = status === "error" ? "error" : "stopped";
		for (const child of childSessions.values()) {
			if (!child.taskStarted || child.taskEnded) continue;
			child.status = how === "error" ? "failed" : "interrupted";
			syncChildTask(child);
		}
		for (const task of commandTasks.values()) if (!task.ended) endCommandTask(task, how);
		for (const id of [...thinking.keys()]) endThinking(id);
		for (const id of openTools) {
			const tool = tools.get(id);
			emit({
				type: "tool-end",
				id,
				status: "error",
				summary: status === "error" ? "did not finish" : "stopped",
				...scoped(tool?.scope)
			});
		}
		openTools.clear();
		emit(status === "error" ? {
			type: "turn-end",
			status,
			error: error ?? "OpenCode failed."
		} : {
			type: "turn-end",
			status
		});
		ended = true;
		shutdown();
	};
	const fail = (error) => finish(stopRequested ? "stopped" : "error", describeError(error, model));
	const isSubagentTool = (tool) => {
		const name = str(tool.call.name).toLowerCase();
		if (name === "subagent" || name === "task") return true;
		const input = tool.call.rawInput;
		if (!input || typeof input !== "object") return false;
		return !!(str(input.agent) || str(input.subagent_type)) && !!(str(input.prompt) || str(input.message));
	};
	const ensureStarted = (tool) => {
		if (tool.started) return;
		tool.started = true;
		openTools.add(tool.id);
		segment++;
		const kind = toolKind(tool.kind, tool.call);
		const label = isSubagentTool(tool) ? "Delegated" : kind === "other" ? str(tool.call.name) || str(tool.call.title) || void 0 : void 0;
		tool.description = commandDescription(tool.kind, tool.call);
		emit({
			type: "tool-start",
			id: tool.id,
			tool: kind,
			target: tool.target,
			...label ? { label } : {},
			...tool.description ? { description: tool.description } : {},
			...scoped(tool.scope)
		});
	};
	/** A command's own words for what it does (OpenCode's bash tool takes a `description`). */
	const commandDescription = (kind, call) => kind === "execute" ? str(call.rawInput?.description).trim().replace(/\s+/g, " ") || void 0 : void 0;
	/** Whether a call has said enough to be shown: where it works, or that it is running. */
	const informative = (call, kind) => kind === "execute" ? !!str(call.rawInput?.command) || call.status !== "pending" : (call.locations?.length ?? 0) > 0 || Object.keys(call.rawInput ?? {}).length > 0 || call.status !== "pending";
	const applyDiffs = (tool, content) => {
		const diffs = contentDiffs(content);
		if (!diffs.length) return;
		const d = diffs[0];
		const key = `${d.path}\u0000${d.oldText?.length ?? -1}\u0000${d.newText.length}`;
		if (key === tool.diffSeen) return;
		tool.diffSeen = key;
		const lines = lineDiff(d.oldText, d.newText);
		ensureStarted(tool);
		emit({
			type: "tool-update",
			id: tool.id,
			summary: diffSummary(lines),
			diff: lines,
			...scoped(tool.scope)
		});
	};
	function trackSubagentCall(tool) {
		if (!isSubagentTool(tool)) return;
		const input = tool.call.rawInput ?? {};
		if (!Object.keys(input).length) return;
		const agentType = str(input.agent) || str(input.subagent_type) || void 0;
		const prompt = str(input.prompt) || str(input.message) || void 0;
		const rawTitle = str(input.description) || str(tool.call.title) || agentType || "Sub-agent";
		const title = rawTitle.length > 120 ? `${rawTitle.slice(0, 119)}…` : rawTitle;
		const sessionId = str(input.sessionID) || str(input.task_id) || void 0;
		const existing = subagentCalls.get(tool.id);
		if (existing) {
			existing.title = title;
			if (agentType) existing.agentType = agentType;
			if (prompt) existing.prompt = prompt;
			if (sessionId) existing.sessionId = sessionId;
		} else subagentCalls.set(tool.id, {
			toolId: tool.id,
			parentScope: tool.scope,
			title,
			agentType,
			prompt,
			sessionId
		});
		if (sessionId) {
			const child = childSessions.get(sessionId);
			if (child && !child.scopeId) bindChildToCall(child, subagentCalls.get(tool.id), tool.scope);
		}
		for (const child of childSessions.values()) if (!child.scopeId) tryBindChild(child);
	}
	function newChild(id, parentId, title, depth) {
		const child = {
			id,
			parentId,
			depth,
			title: title || "Sub-agent",
			status: "created",
			announced: false,
			taskStarted: false,
			taskEnded: false,
			ended: false,
			taskSeq: 0,
			pending: []
		};
		childSessions.set(id, child);
		return child;
	}
	function bindChildToCall(child, call, parentScope) {
		if (child.scopeId) return;
		call.boundChildId = child.id;
		child.scopeId = call.toolId;
		child.parentScope = parentScope;
		if (!child.title) child.title = call.title;
		if (!child.announced) {
			child.announced = true;
			subagentByScope.set(call.toolId, child);
			emit({
				type: "subagent-start",
				id: call.toolId,
				...parentScope ? { parent: parentScope } : {},
				title: child.title || call.title || "Sub-agent",
				...call.agentType ? { agentType: call.agentType } : {},
				...call.prompt ? { prompt: call.prompt } : {},
				background: true
			});
		}
		const pending = child.pending;
		child.pending = [];
		for (const u of pending) processChildUpdate(child, u);
		for (const other of childSessions.values()) if (!other.scopeId && other.parentId === child.id && tryBindChild(other) && other.scopeId) syncChildTask(other);
		syncChildTask(child);
	}
	function bindChildFallback(child, parentScope) {
		if (child.scopeId) return;
		child.scopeId = child.id;
		child.parentScope = parentScope;
		if (!child.announced) {
			child.announced = true;
			subagentByScope.set(child.id, child);
			emit({
				type: "subagent-start",
				id: child.id,
				...parentScope ? { parent: parentScope } : {},
				title: child.title || "Sub-agent",
				background: true
			});
		}
		const pending = child.pending;
		child.pending = [];
		for (const u of pending) processChildUpdate(child, u);
		for (const other of childSessions.values()) if (!other.scopeId && other.parentId === child.id && tryBindChild(other) && other.scopeId) syncChildTask(other);
		syncChildTask(child);
	}
	function tryBindChild(child) {
		if (child.scopeId) return false;
		let parentScope;
		if (child.parentId && child.parentId !== sessionId) {
			const parent = childSessions.get(child.parentId);
			if (!parent?.scopeId) return false;
			parentScope = parent.scopeId;
		}
		const candidates = [...subagentCalls.values()].filter((c) => !c.boundChildId && !c.sessionId && (c.parentScope ?? void 0) === (parentScope ?? void 0));
		const norm = (s) => s.trim().toLowerCase();
		const call = candidates.find((c) => norm(c.title) === norm(child.title)) ?? candidates[0];
		if (call) {
			bindChildToCall(child, call, parentScope);
			return true;
		}
		if (child.status !== "created") {
			bindChildFallback(child, parentScope);
			return true;
		}
		return false;
	}
	function processChildUpdate(child, u) {
		if (child.scopeId) onUpdate(u, child.scopeId, true);
	}
	function syncChildTask(child) {
		if (!child.scopeId) return;
		if (child.status === "running") {
			if (child.taskEnded) {
				child.taskStarted = false;
				child.taskEnded = false;
				child.ended = false;
			}
			if (!child.taskStarted) {
				child.taskSeq++;
				child.taskId = child.taskSeq === 1 ? child.id : `${child.id}:${child.taskSeq}`;
				child.taskStarted = true;
				child.taskEnded = false;
				childByTask.set(child.taskId, child);
				emit({
					type: "task-start",
					id: child.taskId,
					kind: "agent",
					title: child.title || "Sub-agent",
					toolId: child.scopeId
				});
			}
			return;
		}
		if (child.status !== "completed" && child.status !== "interrupted" && child.status !== "failed") return;
		if (child.taskEnded) return;
		const outcome = child.status === "completed" ? "done" : child.status === "failed" ? "error" : "stopped";
		child.taskEnded = true;
		child.ended = true;
		if (child.taskStarted && child.taskId) {
			child.taskStarted = false;
			emit({
				type: "task-end",
				id: child.taskId,
				status: outcome,
				...outcome === "error" && child.error ? { summary: child.error } : {}
			});
			lastTaskEndedAt = Date.now();
			if (idle) {
				childEndedWhileIdle = true;
				const how = outcome === "done" ? "finished" : outcome === "error" ? "failed" : "was stopped";
				finishedWhileIdle.push(`Sub-agent ${how}: ${child.title}`);
			}
		}
		if (child.announced) emit({
			type: "subagent-end",
			id: child.scopeId,
			status: outcome
		});
		if (promptDone && !runningTasks()) scheduleSettle();
	}
	function startCommandTask(shellId, tool) {
		if (commandTasks.has(shellId)) return;
		const title = tool.description || tool.target || "Background command";
		const task = {
			id: shellId,
			toolId: tool.id,
			title,
			ended: false
		};
		commandTasks.set(shellId, task);
		emit({
			type: "task-start",
			id: shellId,
			kind: "command",
			title,
			toolId: tool.id
		});
	}
	function endCommandTask(task, status, summary) {
		if (task.ended) return;
		task.ended = true;
		emit({
			type: "task-end",
			id: task.id,
			status,
			...summary ? { summary } : {}
		});
		lastTaskEndedAt = Date.now();
		if (idle) {
			const how = status === "done" ? "finished" : status === "error" ? "failed" : "was stopped";
			finishedWhileIdle.push(`Background command ${how}: ${task.title}`);
		}
		if (promptDone && !runningTasks()) scheduleSettle();
	}
	function linkChildFromTool(tool, text) {
		if (!isSubagentTool(tool)) return;
		const meta = tool.call.rawOutput?.metadata;
		const rawId = str(meta?.sessionID) || str(meta?.sessionId) || str(meta?.task_id);
		const fromText = /sessionID\s*[:=]\s*(ses_[A-Za-z0-9]+)/i.exec(text)?.[1] ?? "";
		const id = rawId || fromText;
		if (!id) return;
		const call = subagentCalls.get(tool.id);
		let child = childSessions.get(id);
		if (!child) child = newChild(id, sessionId ?? "", call?.title || tool.target || "Sub-agent", tool.scope ? 2 : 1);
		if (call && !call.boundChildId && !child.scopeId) bindChildToCall(child, call, tool.scope);
		if (child.status !== "created") syncChildTask(child);
	}
	function onChildUpdate(p) {
		if (ended || !p) return;
		const id = str(p.childSessionId);
		if (!id) return;
		const root = str(p.rootSessionId);
		if (root && sessionId && root !== sessionId) return;
		const parentId = str(p.parentSessionId);
		const title = str(p.title);
		let child = childSessions.get(id);
		if (!child) child = newChild(id, parentId, title || "Sub-agent", Number(p.depth) || 1);
		if (title) child.title = title;
		if (p.type === "status") {
			const status = str(p.status);
			if (status !== "created" && status !== "running" && status !== "completed" && status !== "interrupted" && status !== "failed") return;
			child.status = status;
			if (p.error !== void 0) child.error = typeof p.error === "string" ? p.error : str(p.error?.message) || str(p.error?.type) || void 0;
			if (!child.scopeId) tryBindChild(child);
			if (child.scopeId) syncChildTask(child);
			return;
		}
		if (p.type === "update") {
			const u = p.update;
			if (!u) return;
			if (child.scopeId) processChildUpdate(child, u);
			else {
				child.pending.push(u);
				if (child.pending.length > 1e3) child.pending.shift();
				if (tryBindChild(child)) syncChildTask(child);
			}
		}
	}
	const onToolCall = (u, scope) => {
		const id = str(u.toolCallId);
		if (!id) return;
		let tool = tools.get(id);
		if (!tool) {
			tool = {
				id,
				kind: str(u.kind) || "other",
				started: false,
				target: "",
				diffSeen: "",
				call: {},
				...scope ? { scope } : {}
			};
			tools.set(id, tool);
		}
		const call = tool.call;
		for (const k of [
			"name",
			"title",
			"kind",
			"status",
			"locations",
			"rawInput",
			"rawOutput"
		]) if (u[k] !== void 0) call[k] = u[k];
		if (u.kind) tool.kind = str(u.kind);
		trackSubagentCall(tool);
		const target = toolTarget(tool.kind, call, cwd);
		if (!tool.started && informative(call, tool.kind)) {
			tool.target = target;
			ensureStarted(tool);
		} else if (tool.started && target && target !== tool.target) {
			tool.target = target;
			emit({
				type: "tool-update",
				id,
				target,
				...scoped(tool.scope)
			});
		}
		const description = tool.started ? commandDescription(tool.kind, call) : void 0;
		if (description && description !== tool.description) {
			tool.description = description;
			emit({
				type: "tool-update",
				id,
				description,
				...scoped(tool.scope)
			});
		}
		applyDiffs(tool, u.content);
		if (u.status === "completed" || u.status === "failed") {
			ensureStarted(tool);
			if (!openTools.has(id)) return;
			openTools.delete(id);
			const text = contentText(u.content);
			const images = contentImages(u.content);
			const output = capTail(text || str(call.rawOutput?.output));
			const failed = u.status === "failed";
			const meta = call.rawOutput?.metadata;
			if (meta?.status === "running" && typeof meta.shellID === "string" && tool.kind === "execute") startCommandTask(meta.shellID, tool);
			if (isSubagentTool(tool)) linkChildFromTool(tool, text);
			const background = meta?.status === "running" && (tool.kind === "execute" || isSubagentTool(tool));
			const summary = failed && output ? output.split("\n")[0].slice(0, 160) : background ? "in background" : void 0;
			emit({
				type: "tool-end",
				id,
				status: failed ? "error" : "ok",
				...tool.kind === "execute" && !background && Number.isSafeInteger(meta?.exit) ? {
					exitCode: meta.exit,
					final: true
				} : {},
				...output ? { output } : {},
				...summary ? { summary } : {},
				...images.length ? { images } : {},
				...scoped(tool.scope)
			});
		} else if (u.status === "in_progress" && tool.started) {
			const live = contentText(u.content);
			if (live) emit({
				type: "tool-update",
				id,
				output: capTail(live),
				...scoped(tool.scope)
			});
		}
	};
	const onPlan = (entries, scope) => {
		const list = entries.filter((e) => e && typeof e.content === "string");
		if (!list.length) return;
		const current = list.find((e) => e.status === "in_progress") ?? list.find((e) => e.status === "pending");
		const done = list.filter((e) => e.status === "completed").length;
		const id = `plan-${++planCount}`;
		segment++;
		emit({
			type: "tool-start",
			id,
			tool: "other",
			target: current?.content ?? `${list.length} steps`,
			label: "Updated plan",
			...scoped(scope)
		});
		emit({
			type: "tool-end",
			id,
			status: "ok",
			summary: `${done}/${list.length}`,
			output: list.map((e) => `${e.status === "completed" ? "[x]" : "[ ]"} ${e.content}`).join("\n"),
			...scoped(scope)
		});
	};
	const isRootActivity = (u) => {
		switch (u.sessionUpdate) {
			case "agent_message_chunk":
			case "agent_thought_chunk":
			case "tool_call":
			case "tool_call_update":
			case "plan": return true;
			default: return false;
		}
	};
	const onUpdate = (u, scope, child = false) => {
		if (replaying || !u) return;
		if (!scope && promptDone && isRootActivity(u)) onRootActivity();
		const tag = scope ? `${scope}:` : "";
		switch (u.sessionUpdate) {
			case "agent_message_chunk": {
				const text = str(u.content?.text);
				if (!text) return;
				for (const id of [...thinking.keys()]) endThinking(id, scope);
				const id = `${tag}${str(u.messageId) || "msg"}:${segment}`;
				started.add(id);
				emit({
					type: "text-delta",
					id,
					text,
					...scoped(scope)
				});
				return;
			}
			case "agent_thought_chunk": {
				const text = str(u.content?.text);
				if (!text) return;
				const id = `${tag}${str(u.messageId) || "thought"}:${segment}`;
				if (!thinking.has(id)) thinking.set(id, Date.now());
				emit({
					type: "thinking-delta",
					id,
					text,
					...scoped(scope)
				});
				return;
			}
			case "tool_call":
			case "tool_call_update":
				for (const id of [...thinking.keys()]) endThinking(id, scope);
				onToolCall(u, scope);
				return;
			case "plan":
				onPlan(Array.isArray(u.entries) ? u.entries : [], scope);
				return;
			case "usage_update": {
				if (child || scope) return;
				const used = Number(u.used);
				const max = Number(u.size);
				if (Number.isFinite(used) && used >= 0) {
					lastContext = {
						used: Math.round(used),
						max: Number.isFinite(max) && max > 0 ? Math.round(max) : 0
					};
					emit({
						type: "context",
						usage: {
							...lastContext,
							at: Date.now()
						}
					});
				}
				return;
			}
		}
	};
	const onPermission = (rpcId, params) => {
		const call = params?.toolCall ?? {};
		const options = Array.isArray(params?.options) ? params.options : [];
		const toolId = str(call.toolCallId);
		const tool = tools.get(toolId);
		const input = {
			...tool?.call.rawInput,
			...call.rawInput
		};
		const request = {
			...call,
			rawInput: input,
			locations: call.locations?.length ? call.locations : tool?.call.locations
		};
		if (tool) {
			for (const k of [
				"name",
				"title",
				"kind",
				"locations",
				"rawInput"
			]) if (call[k] !== void 0 && !(k === "locations" && !call[k].length)) tool.call[k] = call[k];
			applyDiffs(tool, call.content);
		}
		const kind = str(call.kind) || tool?.kind || "other";
		const title = kind === "execute" ? "Run command" : kind === "edit" || kind === "delete" || kind === "move" ? "Change files" : kind === "read" ? "Read outside the project" : kind === "fetch" ? "Fetch from the web" : "Permission needed";
		const command = toolTarget(kind, request, cwd) || str(call.title);
		const reason = kind === "other" && str(call.title) && str(call.title) !== command ? str(call.title) : "";
		const id = `perm-${rpcId}`;
		approvals.set(id, {
			rpcId,
			options
		});
		const ask = permissionAsk(kind, request);
		emit({
			type: "approval",
			id,
			title,
			command,
			reason,
			ask,
			...tool?.started ? { toolId } : {}
		});
	};
	const onRequest = (m) => {
		if (m.method === "session/request_permission") return onPermission(m.id, m.params);
		send({
			id: m.id,
			error: {
				code: -32601,
				message: `Method not found: ${m.method}`
			}
		});
	};
	const respondApproval = (id, allow) => {
		const a = approvals.get(id);
		if (!a) return;
		approvals.delete(id);
		const option = a.options.find((o) => o?.kind === (allow ? "allow_once" : "reject_once"));
		if (!allow);
		send({
			id: a.rpcId,
			result: { outcome: option ? {
				outcome: "selected",
				optionId: option.optionId
			} : { outcome: "cancelled" } }
		});
	};
	const promptBlocks = () => {
		const blocks = [];
		if (options.appendSystemPrompt?.trim()) blocks.push({
			type: "text",
			text: options.appendSystemPrompt.trim()
		});
		if (options.prompt.trim() || !options.images?.length) blocks.push({
			type: "text",
			text: options.prompt
		});
		return blocks;
	};
	const start = async () => {
		const caps = (await request("initialize", {
			protocolVersion: 1,
			clientCapabilities: {
				fs: {
					readTextFile: false,
					writeTextFile: false
				},
				terminal: false,
				subagents: {},
				_meta: { "opencode/child-session-updates": true }
			},
			clientInfo: {
				name: "mango",
				title: "Mango",
				version: "0.1.0"
			}
		}, 3e4))?.agentCapabilities ?? {};
		const params = {
			cwd,
			mcpServers: mcp
		};
		if (options.sessionId) {
			sessionId = options.sessionId;
			const method = caps.sessionCapabilities?.resume ? "session/resume" : caps.loadSession ? "session/load" : null;
			if (!method) throw { message: "This OpenCode cannot resume a conversation. Update OpenCode." };
			replaying = method === "session/load";
			try {
				sessionOptions = (await request(method, {
					sessionId,
					...params
				}, 6e4))?.configOptions ?? [];
			} catch (e) {
				throw { message: `session not found (${str(e?.message)})` };
			} finally {
				replaying = false;
			}
		} else {
			const res = await request("session/new", params, 6e4);
			sessionId = str(res?.sessionId);
			sessionOptions = res?.configOptions ?? [];
			if (!sessionId) throw { message: "OpenCode did not start a session." };
		}
		emit({
			type: "session",
			sessionId
		});
		if (stopRequested) return finish("stopped");
		await request("session/set_mode", {
			sessionId,
			modeId: mode === "plan" ? "plan" : "build"
		}, 15e3);
		if (model !== "default") {
			sessionOptions = (await request("session/set_config_option", {
				sessionId,
				configId: "model",
				value: model
			}, 15e3))?.configOptions ?? sessionOptions;
			const current = sessionOptions.find((o) => o?.id === "model")?.currentValue;
			if (current !== void 0 && current !== model) throw { message: `model not found: ${model}` };
		}
		const effort = effortOption(sessionOptions);
		if (effort) {
			const levels = (effort.options ?? []).map((o) => str(o?.value)).filter(Boolean);
			const chosen = options.effort && levels.includes(options.effort) ? options.effort : null;
			const wanted = chosen ?? (options.sessionId ? "default" : null);
			if (wanted && levels.includes(wanted) && effort.currentValue !== wanted) try {
				await request("session/set_config_option", {
					sessionId,
					configId: str(effort.id) || "effort",
					value: wanted
				}, 15e3);
			} catch (e) {
				if (chosen) throw { message: `OpenCode did not take the effort level "${chosen}": ${str(e?.message)}` };
			}
		}
		if (stopRequested) return finish("stopped");
		const blocks = promptBlocks();
		if (options.images?.length) {
			if (caps.promptCapabilities?.image === false) blocks.push({
				type: "text",
				text: options.images.map((i) => `(image not sent: ${i.name})`).join("\n")
			});
			else for (const img of options.images) blocks.push({
				type: "image",
				data: img.data,
				mimeType: img.mime
			});
		}
		promptSent = true;
		requestStartedAt = Date.now();
		const result = await request("session/prompt", {
			sessionId,
			prompt: blocks
		}, 864e5);
		const u = result?.usage;
		if (u && Number.isFinite(Number(u.inputTokens))) emit({
			type: "usage",
			usage: {
				input: Number(u.inputTokens) + (Number(u.cachedReadTokens) || 0) + (Number(u.cachedWriteTokens) || 0),
				output: (Number(u.outputTokens) || 0) + (Number(u.thoughtTokens) || 0)
			}
		});
		if (stopRequested) return finish("stopped");
		switch (result?.stopReason) {
			case "cancelled": return finish("stopped");
			case "refusal": return finish("error", "The model refused to continue. Rephrase the request or pick another model.");
			case "max_tokens": return finish("error", "The model ran out of output tokens for this reply. Ask it to continue.");
			case "max_turn_requests": return finish("error", "OpenCode stopped after too many model requests in one turn. Ask it to continue.");
			default:
				promptDone = true;
				if (runningTasks()) {
					idle = true;
					emit({ type: "answered" });
				} else if (lastTaskEndedAt >= requestStartedAt) {
					idle = true;
					finishedWhileIdle = [];
					scheduleSettle();
				} else return finish("done");
		}
	};
	const onLine = (line) => {
		let m;
		try {
			m = JSON.parse(line);
		} catch {
			return;
		}
		if (!m || typeof m !== "object") return;
		if (m.method && m.id !== void 0) return onRequest(m);
		if (m.method) {
			if (m.method === "opencode/session/child_update") onChildUpdate(m.params);
			else if (m.method === "session/update") onUpdate(m.params?.update);
			return;
		}
		if (typeof m.id === "number" && waiting.has(m.id)) {
			const w = waiting.get(m.id);
			waiting.delete(m.id);
			clearTimeout(w.timer);
			if (m.error) w.reject(m.error);
			else w.resolve(m.result);
		}
	};
	options.spawn(["acp"], {
		onLine,
		onStderr(line) {
			const c = cleanStderr(line);
			if (c) lastStderr = c;
		},
		onExit(code) {
			exited = true;
			if (ended) return;
			for (const w of waiting.values()) clearTimeout(w.timer);
			waiting.clear();
			if (stopRequested) return finish("stopped");
			if (promptDone && code === 0) return finish("done");
			finish("error", lastStderr ? `OpenCode stopped: ${lastStderr}` : `OpenCode exited unexpectedly${code === null ? "" : ` (code ${code})`}.`);
		}
	}, { OPENCODE_CONFIG_CONTENT: opencodeConfig(mode, options.readDirs ?? [], options.browserMcp, askingServers(options.mcpServers ?? [])) }).then((t) => {
		transport = t;
		if (stopRequested || ended) {
			t.kill().catch(() => {});
			finish("stopped");
			return;
		}
		start().catch(fail);
	}).catch((err) => finish("error", `Could not start OpenCode: ${err instanceof Error ? err.message : String(err)}`));
	return {
		respondApproval,
		interrupt() {
			if (ended) return;
			stopRequested = true;
			for (const [id, a] of approvals) {
				send({
					id: a.rpcId,
					result: { outcome: { outcome: "cancelled" } }
				});
				emit({
					type: "approval-cancelled",
					id
				});
			}
			approvals.clear();
			if (sessionId && promptSent) send({
				method: "session/cancel",
				params: { sessionId }
			});
			if (promptDone) return finish("stopped");
			if (!stopTimer) stopTimer = setTimeout(() => {
				if (!ended) {
					finish("stopped");
					transport?.kill().catch(() => {});
				}
			}, 5e3);
			if (!promptSent && !transport) finish("stopped");
		},
		wrapUp() {
			if (ended || stopRequested || !promptDone || !idle) return;
			finish("done");
		},
		stopTask(id) {
			if (ended) return;
			const child = childByTask.get(id) ?? subagentByScope.get(id);
			if (child) {
				send({
					method: "session/cancel",
					params: { sessionId: sessionId ?? child.id }
				});
				if (child.status !== "completed" && child.status !== "interrupted" && child.status !== "failed") {
					child.status = "interrupted";
					syncChildTask(child);
				}
				return;
			}
			const shell = commandTasks.get(id);
			if (shell) {
				send({
					method: "session/cancel",
					params: { sessionId: sessionId ?? "" }
				});
				endCommandTask(shell, "stopped");
			}
		},
		async taskOutput(id) {
			const tool = [...commandTasks.values()].find((t) => t.id === id)?.toolId;
			if (!tool) return null;
			const call = tools.get(tool)?.call;
			return str(call?.rawOutput?.output) || null;
		}
	};
}
/** One short-lived `opencode acp` for a request that costs nothing: `work` gets a request function. */
function askAcp(spawn, what, work) {
	return new Promise((resolve, reject) => {
		let transport = null;
		let nextId = 1;
		let done = false;
		const pending = /* @__PURE__ */ new Map();
		let gotCommands;
		const commands = new Promise((r) => {
			gotCommands = r;
		});
		const finish = (value, why) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			transport?.closeStdin().catch(() => {});
			const t = transport;
			setTimeout(() => t?.kill().catch(() => {}), 1500);
			if (value) resolve(value.ok);
			else reject(new Error(why ?? `OpenCode did not ${what}.`));
		};
		const timer = setTimeout(() => finish(null, `OpenCode took too long to ${what}.`), 3e4);
		const request = (method, params) => new Promise((ok, fail) => {
			const id = nextId++;
			pending.set(id, (result, error) => error ? fail(new Error(str(error?.message) || "OpenCode failed.")) : ok(result));
			transport?.write(JSON.stringify({
				jsonrpc: "2.0",
				id,
				method,
				params
			})).catch(fail);
		});
		spawn(["acp"], {
			onLine(line) {
				let m;
				try {
					m = JSON.parse(line);
				} catch {
					return;
				}
				if (m?.method === "session/update" && m.params?.update?.sessionUpdate === "available_commands_update") {
					gotCommands((m.params.update.availableCommands ?? []).filter((c) => typeof c?.name === "string").map((c) => ({
						name: c.name,
						...str(c.description) ? { description: str(c.description) } : {},
						...str(c.input?.hint) ? { argumentHint: str(c.input.hint) } : {}
					})));
					return;
				}
				if (m?.method && m.id !== void 0) {
					transport?.write(JSON.stringify({
						jsonrpc: "2.0",
						id: m.id,
						error: {
							code: -32601,
							message: "Method not found"
						}
					})).catch(() => {});
					return;
				}
				if (typeof m?.id !== "number" || !pending.has(m.id)) return;
				const settle = pending.get(m.id);
				pending.delete(m.id);
				settle(m.result, m.error);
			},
			onExit: () => finish(null, `OpenCode exited before it could ${what}.`)
		}).then(async (t) => {
			transport = t;
			if (done) {
				t.kill().catch(() => {});
				return;
			}
			await request("initialize", {
				protocolVersion: 1,
				clientCapabilities: {},
				clientInfo: {
					name: "mango",
					title: "Mango",
					version: "0.1.0"
				}
			});
			finish({ ok: await work(request, { commands }) });
		}).catch((err) => finish(null, err instanceof Error ? err.message : String(err)));
	});
}
/** The session config option that holds reasoning effort (OpenCode's `effort`, ACP's `thought_level`). */
function effortOption(configOptions) {
	return (configOptions ?? []).find((o) => o?.category === "thought_level" || o?.id === "effort");
}
/**
* The effort levels a session's config options offer, lowest first. `default` is left out: it means
* the model's own level, which the chat picks by choosing none.
*/
function effortLevels(configOptions) {
	return (effortOption(configOptions)?.options ?? []).map((o) => str(o?.value)).filter((v) => v && v !== "default");
}
/** `provider/model` lines of `opencode models`, the CLI's own ids (OpenCode Go's `opencode-go/…` too once connected). */
function parseModels(lines) {
	const models = [{
		id: "default",
		label: "Default",
		hint: "Whatever OpenCode is configured to use"
	}];
	for (const raw of lines) {
		const id = raw.replace(/\u001B\[[0-9;]*[A-Za-z]/g, "").trim();
		if (!/^[\w.-]+\/\S+$/.test(id) || models.some((m) => m.id === id)) continue;
		models.push({
			id,
			label: id
		});
	}
	return models;
}
/** The answer of `model.list`. A provider's settings are in it too, its key included: nothing else of it is kept or shown. */
function modelFacts(answer) {
	const facts = /* @__PURE__ */ new Map();
	for (const m of Array.isArray(answer?.data) ? answer.data : []) {
		if (!str(m?.id) || !str(m?.providerID)) continue;
		const released = Number(m.time?.released);
		facts.set(`${m.providerID}/${m.id}`, {
			name: str(m.name),
			efforts: (Array.isArray(m.variants) ? m.variants : []).map((v) => str(v?.id)).filter((v) => v && v !== "default"),
			...released > 0 ? { released } : {}
		});
	}
	return facts;
}
/**
* The models of the providers OpenCode is connected to (`opencode models`), each with its name and the effort levels it
* accepts, the newest first inside each provider, and the one a new session in `cwd` runs. No turn runs, so no quota is
* spent.
*
* Names, levels and release dates come from `model.list`, all in one answer. OpenCode 1.x has no `api` command, and its
* service leaves models out while it is still loading a folder: a session is asked for the levels that are missing. That
* session also says what runs by default: the API's `model.default` names another model until the folder is loaded, and
* nothing in its answer tells.
*/
async function listModels(spawn, cwd) {
	const models = await modelsFromCli(spawn);
	const missing = (facts) => models.map((m) => m.id).filter((id) => id !== "default" && !facts.has(id));
	const first = factsFromApi(spawn, cwd);
	let all;
	/** Asked again when some are missing: once a session was opened in the folder, the service has had its time. */
	const facts = () => all ??= first.then(async (known) => known.size && missing(known).length ? new Map([...known, ...await factsFromApi(spawn, cwd)]) : known);
	const nothing = {
		runs: "",
		efforts: /* @__PURE__ */ new Map()
	};
	const session = cwd ? await askSession(spawn, cwd, async () => missing(await facts())).catch(() => nothing) : nothing;
	return orderModels(models, await facts(), session);
}
function orderModels([own, ...models], facts, session) {
	const providers = /* @__PURE__ */ new Map();
	for (const { id } of models) {
		const fact = facts.get(id);
		const label = fact?.name || readableModel(id);
		const efforts = fact?.efforts ?? session.efforts.get(id) ?? [];
		const provider = id.slice(0, id.indexOf("/"));
		const group = providers.get(provider) ?? [];
		providers.set(provider, group);
		group.push({
			model: {
				id,
				label,
				...efforts.length ? { efforts } : {}
			},
			label,
			released: fact?.released
		});
	}
	const list = [...providers.values()].flatMap((group) => group.sort(byRelease).map((x) => x.model));
	const running = list.find((m) => m.id === session.runs);
	return [{
		...own,
		...running ? {
			hint: `OpenCode's choice: ${running.label}`,
			...running.efforts ? { efforts: running.efforts } : {},
			runs: running.id
		} : {}
	}, ...list];
}
/** Runs a command that prints an answer and ends. Rejects only when it cannot be started. */
function printed(spawn, args, limitMs) {
	return new Promise((resolve, reject) => {
		const lines = [];
		let err = "";
		let done = false;
		let transport = null;
		const finish = (code, slow = false) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			resolve({
				lines,
				code,
				err,
				slow
			});
		};
		const timer = setTimeout(() => {
			finish(null, true);
			transport?.kill().catch(() => {});
		}, limitMs);
		spawn(args, {
			onLine: (l) => lines.push(l),
			onStderr: (l) => {
				const c = cleanStderr(l);
				if (c) err = c;
			},
			onExit: (code) => finish(code)
		}).then((t) => {
			transport = t;
			if (done) t.kill().catch(() => {});
			else t.closeStdin().catch(() => {});
		}).catch((e) => {
			clearTimeout(timer);
			reject(e instanceof Error ? e : new Error(String(e)));
		});
	});
}
/** The ids `opencode models` lists, default first. */
async function modelsFromCli(spawn) {
	const { lines, code, err, slow } = await printed(spawn, ["models"], 3e4);
	const models = parseModels(lines);
	if (models.length > 1) return models;
	if (slow) throw new Error("OpenCode took too long to list its models.");
	if (code) throw new Error(`OpenCode could not list its models${err ? `: ${err}` : "."}`);
	throw new Error("OpenCode listed no models. Connect a provider with `opencode auth login`.");
}
/** The models as OpenCode's service knows them in `cwd` (without one: in the user's home). Empty when it does not say. */
async function factsFromApi(spawn, cwd) {
	try {
		const { lines } = await printed(spawn, [
			"api",
			"model.list",
			...cwd ? ["--param", `location[directory]=${cwd}`] : []
		], 1e4);
		return modelFacts(JSON.parse(lines.join("\n")));
	} catch {
		return /* @__PURE__ */ new Map();
	}
}
/**
* One session in `cwd`: the model it starts with, and the effort levels of each of `ids` by switching to it. They are
* the model's, not the provider's (and absent on models that take none). The session is closed afterwards, so it is
* not left in the user's session list.
*/
function askSession(spawn, cwd, ids) {
	return askAcp(spawn, "read its effort levels", async (request) => {
		const res = await request("session/new", {
			cwd,
			mcpServers: []
		});
		const sessionId = str(res?.sessionId);
		if (!sessionId) throw new Error("OpenCode did not start a session.");
		const efforts = /* @__PURE__ */ new Map();
		try {
			for (const id of await ids()) try {
				const answer = await request("session/set_config_option", {
					sessionId,
					configId: "model",
					value: id
				});
				efforts.set(id, effortLevels(answer?.configOptions));
			} catch {}
		} finally {
			await request("session/close", { sessionId }).catch(() => {});
		}
		return {
			runs: str((res.configOptions ?? []).find((o) => o?.id === "model")?.currentValue),
			efforts
		};
	});
}
/** OpenCode Go's allowance and Console budgets come from the OpenCode account, not a Go API key. */
var USAGE_SIGN_IN = "OpenCode Go usage and Console budgets come from your OpenCode account.";
var CONSOLE_URL = "https://opencode.ai/console";
/** Where OpenCode's usage console lives: the workspace's own link when it gives one, else its console. */
function consoleUrl(data) {
	const raw = str(data?.workspace?.usageURL);
	try {
		const u = new URL(raw);
		if (u.protocol === "https:" || u.protocol === "http:") return raw;
	} catch {}
	return CONSOLE_URL;
}
/**
* OpenCode's own usage limits (`experimental.usage.limits`): the OpenCode Go allowance (rolling, weekly,
* monthly) and the Console workspace's budgets. Read through a private server (`--standalone`), so nothing
* is left running and no project is touched.
*/
async function readUsage(spawn) {
	const { lines, code, err, slow } = await printed(spawn, [
		"api",
		"experimental.usage.limits",
		"--standalone"
	], 2e4);
	if (slow) throw new Error("OpenCode took too long to read its usage limits.");
	if (code) throw new Error(`OpenCode could not read its usage limits${err ? `: ${err}` : "."}`);
	let answer;
	try {
		answer = JSON.parse(lines.join("\n"));
	} catch {
		throw new Error("OpenCode did not answer with its usage limits.");
	}
	return answer?.data ? usageFromLimits(answer.data) : {
		plan: null,
		windows: [],
		note: USAGE_SIGN_IN,
		connect: true,
		url: CONSOLE_URL
	};
}
/**
* OpenCode's `UsageLimits.Info` as Mango's windows: Go's three meters, then any Console budgets (as a
* percentage of the money allowed). Exported for the tests; unknown values are left out, never guessed.
*/
function usageFromLimits(data) {
	const windows = [];
	const meter = (id, label, m) => {
		if (typeof m?.percent !== "number" || !Number.isFinite(m.percent)) return;
		windows.push({
			id,
			label,
			percent: Math.max(0, Math.min(100, m.percent)),
			resetsAt: typeof m.resetsAt === "number" ? m.resetsAt : null
		});
	};
	meter("rolling", "Rolling", data?.go?.rolling);
	meter("weekly", "Weekly", data?.go?.weekly);
	meter("monthly", "Monthly", data?.go?.monthly);
	const budgets = (Array.isArray(data?.budgets) ? data.budgets : []).filter((b) => Number.isFinite(Number(b?.limit)) && Number(b.limit) > 0);
	for (const b of budgets) {
		const spent = Number.isFinite(Number(b.spent)) ? Number(b.spent) : 0;
		const model = Array.isArray(b.models) && b.models.length === 1 ? str(b.models[0]?.name) : "";
		windows.push({
			id: `budget:${str(b.id) || windows.length}`,
			label: model ? `Budget · ${model}` : "Budget",
			percent: Math.max(0, Math.min(100, spent / Number(b.limit) * 100)),
			resetsAt: typeof b.resetsAt === "number" ? b.resetsAt : null
		});
	}
	return {
		plan: null,
		windows,
		url: consoleUrl(data),
		...budgets.length ? { note: `Console budgets: ${budgets.map((b) => `$${(Number.isFinite(Number(b.spent)) ? Number(b.spent) : 0).toFixed(2)} of $${Number(b.limit).toFixed(2)}`).join(", ")}.` } : {}
	};
}
/** OpenCode's commands and skills for `cwd`: a session is opened, read from and closed again. */
function listCommands(spawn, cwd) {
	return askAcp(spawn, "list its commands", async (request, updates) => {
		const sessionId = str((await request("session/new", {
			cwd,
			mcpServers: []
		}))?.sessionId);
		const found = await Promise.race([updates.commands, new Promise((r) => setTimeout(() => r([]), 3e3))]);
		if (sessionId) await request("session/close", { sessionId }).catch(() => {});
		return found;
	});
}
var opencodeAdapter = {
	id: "opencode",
	run,
	listModels,
	readUsage,
	listCommands
};
// app/coordinator/providers.ts
/** `providers.rs`'s `CLEARED`, for a handoff that does not list them. */
var CLEARED = [
	"ANTHROPIC_API_KEY",
	"ANTHROPIC_AUTH_TOKEN",
	"ANTHROPIC_BASE_URL",
	"ANTHROPIC_MODEL",
	"ANTHROPIC_SMALL_FAST_MODEL",
	"ANTHROPIC_DEFAULT_FABLE_MODEL",
	"ANTHROPIC_DEFAULT_OPUS_MODEL",
	"ANTHROPIC_DEFAULT_SONNET_MODEL",
	"ANTHROPIC_DEFAULT_HAIKU_MODEL",
	"ANTHROPIC_CUSTOM_HEADERS",
	"ANTHROPIC_BETAS",
	"CLAUDE_CODE_SUBAGENT_MODEL",
	"CLAUDE_CODE_USE_BEDROCK",
	"CLAUDE_CODE_USE_VERTEX",
	"CLAUDE_CODE_USE_FOUNDRY",
	"CLAUDE_CODE_EFFORT_LEVEL",
	"CLAUDE_CODE_AUTO_COMPACT_WINDOW",
	"CLAUDE_CODE_MAX_CONTEXT_TOKENS",
	"API_TIMEOUT_MS",
	"CLAUDE_CODE_SUBPROCESS_ENV_SCRUB"
];
var KEY_VARS = /* @__PURE__ */ new Set(["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY"]);
var VAR = /^[A-Z][A-Z0-9_]{0,63}$/;
/** The handoff line, checked: anything else is no provider. Never throws, never echoes what it read. */
function parseHandoff(line) {
	const out = {
		v: 1,
		providers: {}
	};
	let v;
	try {
		v = JSON.parse(line);
	} catch {
		return out;
	}
	if (!v || typeof v !== "object" || typeof v.providers !== "object" || !v.providers) return out;
	for (const [id, p] of Object.entries(v.providers)) {
		if (!/^[a-z0-9-]{1,32}$/.test(id) || !p || typeof p !== "object" || typeof p.key !== "string" || !p.key || p.key.length > 1024) continue;
		const env = {};
		for (const [k, val] of Object.entries(p.env && typeof p.env === "object" ? p.env : {})) if (VAR.test(k) && typeof val === "string" && !KEY_VARS.has(k)) env[k] = val;
		const keyVar = typeof p.keyVar === "string" && KEY_VARS.has(p.keyVar) ? p.keyVar : "ANTHROPIC_AUTH_TOKEN";
		const remove = Array.isArray(p.remove) ? p.remove.filter((x) => typeof x === "string" && VAR.test(x)) : CLEARED;
		const settings = typeof p.settings === "string" && p.settings.length < 65536 && !p.settings.includes(p.key) ? p.settings : void 0;
		out.providers[id] = {
			name: typeof p.name === "string" ? p.name.slice(0, 40) : id,
			env,
			key: p.key,
			keyVar,
			remove,
			...settings ? { settings } : {}
		};
	}
	return out;
}
/** The child's environment and the extra arguments for a provider run (the key only in the environment). */
function providerSpawn(base, p) {
	const env = {};
	for (const [k, v] of Object.entries(base)) if (typeof v === "string") env[k] = v;
	for (const k of [...p.remove ?? CLEARED, ...CLEARED]) delete env[k];
	Object.assign(env, p.env);
	env[p.keyVar ?? "ANTHROPIC_AUTH_TOKEN"] = p.key;
	return {
		env,
		args: ["--settings", p.settings ?? JSON.stringify({ env: p.env })]
	};
}
// app/utils/approvalRules.ts
/** The modes in which rules decide: the others never ask (Full auto) or must not act (Plan). */
var rulesApply = (mode) => mode === "ask" || mode === "edits";
var MAX_COMMAND = 1e4;
var MAX_DEPTH = 6;
var RESERVED = /* @__PURE__ */ new Set([
	"if",
	"then",
	"else",
	"elif",
	"fi",
	"for",
	"while",
	"until",
	"do",
	"done",
	"case",
	"esac",
	"function",
	"select",
	"time",
	"coproc",
	"!",
	"[[",
	"]]",
	"{",
	"}"
]);
var BLANK = /* @__PURE__ */ new Set([" ", "	"]);
/**
* The end of a `$(…)` that starts at `from` (just after the opening parenthesis): the index of its closing
* parenthesis, or -1. Quotes and nested substitutions are skipped.
*/
function closeParen(src, from) {
	let depth = 1;
	for (let i = from; i < src.length; i++) {
		const c = src[i];
		if (c === "\\") {
			i++;
			continue;
		}
		if (c === "'") {
			const end = src.indexOf("'", i + 1);
			if (end < 0) return -1;
			i = end;
			continue;
		}
		if (c === "\"") {
			let j = i + 1;
			for (; j < src.length && src[j] !== "\""; j++) if (src[j] === "\\") j++;
			if (j >= src.length) return -1;
			i = j;
			continue;
		}
		if (c === "`") {
			let j = i + 1;
			for (; j < src.length && src[j] !== "`"; j++) if (src[j] === "\\") j++;
			if (j >= src.length) return -1;
			i = j;
			continue;
		}
		if (c === "(") depth++;
		else if (c === ")" && --depth === 0) return i;
	}
	return -1;
}
/**
* Split a POSIX shell command line into the simple commands it runs, those inside command substitutions
* included. Null when it cannot be read for certain: then nothing may be allowed by a rule.
*/
function parseShell(src, depth = 0) {
	if (depth > MAX_DEPTH || src.length > MAX_COMMAND || /[\0\r]/.test(src)) return null;
	const out = [];
	const inner = [];
	let cmd = {
		words: [],
		redirects: []
	};
	let word = null;
	let pending = null;
	/** After `&&`, `||` or `|`: a command must follow. */
	let needCommand = false;
	const start = () => word ??= {
		text: "",
		raw: "",
		dynamic: false
	};
	const endWord = () => {
		if (!word) return true;
		const w = word;
		word = null;
		if (pending) {
			pending.target = w;
			cmd.redirects.push(pending);
			pending = null;
			return true;
		}
		if (!cmd.words.length) {
			if (/^[A-Za-z_]\w*\+?=/.test(w.raw) || RESERVED.has(w.raw) || w.dynamic) return false;
		}
		if (w.raw === "{" || w.raw === "}") return false;
		cmd.words.push(w);
		return true;
	};
	const endCommand = (binary) => {
		if (!endWord() || pending) return false;
		const empty = !cmd.words.length && !cmd.redirects.length;
		if (empty && (binary || needCommand)) return false;
		if (!empty) out.push(cmd);
		cmd = {
			words: [],
			redirects: []
		};
		needCommand = binary;
		return true;
	};
	/** `$…` at `i` (the dollar sign); the index after it, or -1 when it can't be read. */
	const dollar = (i) => {
		const w = start();
		const next = src[i + 1];
		if (next === "[") return -1;
		if (next === "(") {
			if (src[i + 2] === "(") return -1;
			const close = closeParen(src, i + 2);
			if (close < 0) return -1;
			const sub = parseShell(src.slice(i + 2, close), depth + 1);
			if (!sub) return -1;
			inner.push(...sub);
			w.raw += src.slice(i, close + 1);
			w.text += src.slice(i, close + 1);
			w.dynamic = true;
			return close + 1;
		}
		if (next === "{") {
			const m = /^\{[A-Za-z_]\w*\}/.exec(src.slice(i + 1));
			if (!m) return -1;
			w.raw += `$${m[0]}`;
			w.text += `$${m[0]}`;
			w.dynamic = true;
			return i + 1 + m[0].length;
		}
		if (next === "'" || next === "\"") return -1;
		const m = /^(?:[A-Za-z_]\w*|[0-9?$!#@*-])/.exec(src.slice(i + 1));
		if (m) {
			w.raw += `$${m[0]}`;
			w.text += `$${m[0]}`;
			w.dynamic = true;
			return i + 1 + m[0].length;
		}
		w.raw += "$";
		w.text += "$";
		return i + 1;
	};
	/** A backtick substitution at `i`; the index after it, or -1. */
	const backtick = (i) => {
		const end = src.indexOf("`", i + 1);
		if (end < 0) return -1;
		const body = src.slice(i + 1, end);
		if (body.includes("\\")) return -1;
		const sub = parseShell(body, depth + 1);
		if (!sub) return -1;
		inner.push(...sub);
		const w = start();
		w.raw += src.slice(i, end + 1);
		w.text += src.slice(i, end + 1);
		w.dynamic = true;
		return end + 1;
	};
	let i = 0;
	while (i < src.length) {
		const c = src[i];
		if (c === "\\") {
			if (src[i + 1] === "\n") {
				i += 2;
				continue;
			}
			if (i + 1 >= src.length) return null;
			const w = start();
			w.raw += src.slice(i, i + 2);
			w.text += src[i + 1];
			i += 2;
			continue;
		}
		if (c === "'") {
			const end = src.indexOf("'", i + 1);
			if (end < 0) return null;
			const w = start();
			w.raw += src.slice(i, end + 1);
			w.text += src.slice(i + 1, end);
			i = end + 1;
			continue;
		}
		if (c === "\"") {
			const w = start();
			w.raw += "\"";
			let j = i + 1;
			for (;;) {
				if (j >= src.length) return null;
				const d = src[j];
				if (d === "\"") break;
				if (d === "\\") {
					const e = src[j + 1];
					if (e === void 0) return null;
					if (e === "\n") {
						j += 2;
						continue;
					}
					if ("$`\"\\".includes(e)) {
						w.text += e;
						w.raw += `\\${e}`;
						j += 2;
						continue;
					}
					w.text += "\\";
					w.raw += "\\";
					j++;
					continue;
				}
				if (d === "$") {
					const at = dollar(j);
					if (at < 0) return null;
					j = at;
					continue;
				}
				if (d === "`") {
					const at = backtick(j);
					if (at < 0) return null;
					j = at;
					continue;
				}
				w.text += d;
				w.raw += d;
				j++;
			}
			w.raw += "\"";
			i = j + 1;
			continue;
		}
		if (c === "$") {
			const at = dollar(i);
			if (at < 0) return null;
			i = at;
			continue;
		}
		if (c === "`") {
			const at = backtick(i);
			if (at < 0) return null;
			i = at;
			continue;
		}
		if (BLANK.has(c)) {
			if (!endWord()) return null;
			i++;
			continue;
		}
		if (c === "\n") {
			if (!endCommand(false)) return null;
			i++;
			continue;
		}
		if (c === ";") {
			if (src[i + 1] === ";" || src[i + 1] === "&") return null;
			if (!endCommand(false)) return null;
			i++;
			continue;
		}
		if (c === "|") {
			if (!endCommand(true)) return null;
			i += src[i + 1] === "|" || src[i + 1] === "&" ? 2 : 1;
			continue;
		}
		if (c === "&") {
			if (src[i + 1] === "&") {
				if (!endCommand(true)) return null;
				i += 2;
				continue;
			}
			if (src[i + 1] === ">") {
				if (!endWord() || pending) return null;
				pending = {
					dir: ">",
					dup: false,
					target: null
				};
				i += src[i + 2] === ">" ? 3 : 2;
				continue;
			}
			if (!endCommand(false)) return null;
			i++;
			continue;
		}
		if (c === "<" || c === ">") {
			const before = word;
			if (before && /^\d+$/.test(before.raw)) word = null;
			else if (!endWord()) return null;
			if (pending) return null;
			const next = src[i + 1];
			if (c === "<" && (next === "<" || next === ">" || next === "(")) return null;
			if (c === ">" && next === "(") return null;
			let j = i + 1;
			if (c === ">" && (next === ">" || next === "|")) j++;
			if (src[j] === "&") {
				const m = /^(?:\d+|-)(?=$|[ \t\n;|&<>])/.exec(src.slice(j + 1));
				if (m) {
					cmd.redirects.push({
						dir: c,
						dup: true,
						target: null
					});
					i = j + 1 + m[0].length;
					continue;
				}
				if (c === "<" || /[\d-]/.test(src[j + 1] ?? "")) return null;
				j++;
			}
			pending = {
				dir: c,
				dup: false,
				target: null
			};
			i = j;
			continue;
		}
		if (c === "(" || c === ")") return null;
		if (c === "#" && !word) return null;
		const w = start();
		w.raw += c;
		w.text += c;
		if ("*?[{}".includes(c) || c === "~" && w.raw === "~") w.dynamic = true;
		i++;
	}
	if (!endCommand(false) || needCommand) return null;
	return [...out, ...inner];
}
/** A rule's command prefix as words; null when it is not one plain command. */
function prefixWords(pattern) {
	if (/[\r\n]/.test(pattern) || /[;&]$/.test(pattern.trim())) return null;
	const parsed = parseShell(pattern.trim());
	if (!parsed || parsed.length !== 1) return null;
	const [only] = parsed;
	if (!only.words.length || only.redirects.length || only.words.some((w) => w.dynamic)) return null;
	return only.words.map((w) => w.text);
}
var startsWith = (cmd, prefix) => cmd.words.length >= prefix.length && prefix.every((p, i) => !cmd.words[i].dynamic && cmd.words[i].text === p);
var isWindowsPath = (p) => /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\");
/**
* `path` relative to `root`, with forward slashes, when it lies inside it (`..` and `.` resolved; the
* root itself does not count). Null when it is outside, or cannot be told without running a shell
* (`~`, `$VAR`). Purely lexical: links are followed by the caller (`fs_inside`).
*/
function insideRoot(path, root, base = root) {
	if (!path || !root || /^~|\$|\0/.test(path)) return null;
	const win = isWindowsPath(root);
	if (win && (/^[\\/]/.test(path) && !isWindowsPath(path) || /:/.test(path.replace(/^[a-z]:[\\/]/i, "")) || path.split(/[\\/]/).some((s) => s !== "." && s !== ".." && /[. ]$/.test(s)))) return null;
	if (!win && (path.includes("\\") || root.includes("\\"))) return null;
	const norm = (p) => win ? p.replace(/\\/g, "/") : p;
	const full = (win ? isWindowsPath(path) : path.startsWith("/")) ? norm(path) : `${norm(base).replace(/\/+$/, "")}/${norm(path)}`;
	const resolve = (p) => {
		const parts = [];
		for (const seg of p.split("/")) {
			if (!seg || seg === ".") continue;
			if (seg === "..") {
				if (!parts.length) return null;
				parts.pop();
			} else parts.push(seg);
		}
		return parts;
	};
	const segs = resolve(full);
	const rootSegs = resolve(norm(root));
	if (!segs || !rootSegs || segs.length <= rootSegs.length) return null;
	const same = (a, b) => win ? a.toLowerCase() === b.toLowerCase() : a === b;
	if (!rootSegs.every((s, i) => same(s, segs[i]))) return null;
	return segs.slice(rootSegs.length).join("/");
}
var KEY_EXTENSIONS = [
	"pem",
	"key",
	"p12",
	"pfx",
	"crt",
	"cer",
	"der",
	"p8",
	"jks",
	"keystore",
	"ppk",
	"gpg"
];
var PROTECTED_DIRS = /* @__PURE__ */ new Set([
	".git",
	".ssh",
	".gnupg",
	".claude",
	".codex",
	".opencode"
]);
var PROTECTED_FILES = /* @__PURE__ */ new Set([
	".mcp.json",
	"opencode.json",
	"opencode.jsonc"
]);
/**
* Why a path inside the project may never be allowed by a rule, or null: git's own files, env files,
* keys and certificates, SSH and GPG folders, and the agents' own settings (where a rule could grant
* the agent more: hooks, permissions, MCP servers).
*/
function protectedPath(rel) {
	const segs = rel.toLowerCase().split("/");
	const name = segs[segs.length - 1] ?? "";
	if (segs.includes(".git")) return "git";
	if (segs.some((s) => s.startsWith(".env") || s.endsWith(".env"))) return "env";
	if (segs.includes(".ssh") || segs.includes(".gnupg")) return "key";
	const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
	if (KEY_EXTENSIONS.includes(ext) || /^id_(rsa|dsa|ecdsa|ed25519)(_sk)?(\.pub)?$/.test(name)) return "key";
	if (segs.some((s) => PROTECTED_DIRS.has(s)) || PROTECTED_FILES.has(name)) return "agent";
	return null;
}
/** A glob relative to the project as a regular expression: `**` any folders, `*` and `?` within a name. */
function globRegex(pattern, ignoreCase = false) {
	let p = pattern.trim().replace(/\\/g, "/").replace(/^\.\//, "");
	if (p.endsWith("/")) p += "**";
	const segs = p.split("/").filter(Boolean);
	let re = "";
	segs.forEach((seg, i) => {
		const last = i === segs.length - 1;
		if (seg === "**") {
			re += last ? ".*" : "(?:[^/]+/)*";
			return;
		}
		re += seg.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
		if (!last) re += "/";
	});
	return new RegExp(`^${re}$`, ignoreCase ? "i" : "");
}
var HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** A host name as rules compare it (lower case, no trailing dot), or null when it isn't one. */
function cleanHost(host) {
	const h = host.trim().toLowerCase().replace(/\.$/, "");
	return h.length <= 253 && HOST.test(h) ? h : null;
}
/** The host of an http(s) URL, or null. */
function urlHost(url) {
	try {
		const u = new URL(url);
		return u.protocol === "http:" || u.protocol === "https:" ? cleanHost(u.hostname) : null;
	} catch {
		return null;
	}
}
function hostMatches(host, pattern) {
	const p = pattern.trim().toLowerCase().replace(/\.$/, "");
	if (p.startsWith("*.")) return host.endsWith(p.slice(1)) && host.length > p.length - 1;
	return host === p;
}
var MCP_NAME = /^[\w.-]{1,64}$/;
/** A rule as one line of text: the command prefix, the glob, the domain, `server · tool`. */
function ruleText(r) {
	if (r.kind === "mcp") return `${r.server ?? ""} · ${r.tool === "*" ? "*" : r.tool ?? ""}`;
	return r.pattern.trim();
}
var refOf = ({ rule, scope }) => ({
	id: rule.id,
	scope,
	action: rule.action,
	kind: rule.kind,
	text: ruleText(rule)
});
/** Project rules first, so a project's rule is the one named when both match. */
var ordered = (sets, action) => [...sets.project.filter((r) => r.action === action).map((rule) => ({
	rule,
	scope: "project"
})), ...sets.global.filter((r) => r.action === action).map((rule) => ({
	rule,
	scope: "global"
}))];
var commandMatch = (cmd, rules) => rules.find((s) => s.rule.kind === "command" && startsWith(cmd, prefixWords(s.rule.pattern) ?? ["\0"]));
/**
* For a command that could not be split, the pieces a deny rule is still checked against: deny is the
* safe direction, so a rough split will do.
*/
var roughPieces = (command) => command.split(/&&|\|\||[;|&\n`()]|\$\(/).map((s) => s.trim().split(/\s+/).map((w) => w.replace(/^['"]|['"]$/g, ""))).filter((w) => w[0]);
var pathMatch = (rel, kinds, rules, ignoreCase) => rules.find((s) => kinds.includes(s.rule.kind) && globRegex(s.rule.pattern, ignoreCase).test(rel));
var mcpMatch = (server, tool, rules) => rules.find((s) => s.rule.kind === "mcp" && s.rule.server === server && (s.rule.tool === "*" || s.rule.tool === tool));
var dedupe = (list) => {
	const seen = /* @__PURE__ */ new Set();
	return list.filter((s) => !seen.has(s.rule.id) && seen.add(s.rule.id)).map(refOf);
};
/** Commands that change the folder later commands of the line run in. */
var MOVES = /* @__PURE__ */ new Set([
	"cd",
	"pushd",
	"popd",
	"command",
	"builtin",
	"eval",
	"source",
	"."
]);
/**
* Whether the rules decide `ask` for a run in `root` (its folder: the project, or the chat's worktree),
* and which rules did. Null: no rule decides, ask the user. Only in Ask first and Accept edits.
*/
function decideApproval(ask, sets, root, mode) {
	if (!ask || !rulesApply(mode) || !root) return null;
	const deny = ordered(sets, "deny");
	const allow = ordered(sets, "allow");
	const ignoreCase = isWindowsPath(root);
	const denied = (hits) => {
		const found = hits.filter((h) => !!h);
		return found.length ? {
			action: "deny",
			rules: dedupe(found)
		} : null;
	};
	const allowed = (hits) => hits.length && hits.every((h) => !!h) ? {
		action: "allow",
		rules: dedupe(hits)
	} : null;
	switch (ask.kind) {
		case "command": {
			const parsed = parseShell(ask.command);
			if (!parsed) return denied(roughPieces(ask.command).map((words) => deny.find((s) => s.rule.kind === "command" && (prefixWords(s.rule.pattern) ?? ["\0"]).every((p, i) => words[i] === p))));
			const no = denied(parsed.map((c) => commandMatch(c, deny)));
			if (no) return no;
			if (!parsed.length || isWindowsPath(root)) return null;
			if (ask.cwd && !commandFolder(ask.cwd, root)) return null;
			const base = ask.cwd || root;
			const moves = parsed.some((c) => MOVES.has(c.words[0]?.text ?? ""));
			const hits = [];
			let redirect = 0;
			for (const c of parsed) {
				hits.push(commandMatch(c, allow));
				for (const r of c.redirects) {
					if (r.dup) continue;
					const t = r.target;
					if (!t || t.dynamic) return null;
					if (t.text === "/dev/null") continue;
					if (r.dir === "<" || moves) return null;
					const rel = insideRoot(t.text, root, base);
					if (!rel) return null;
					const blocked = denied([pathMatch(rel, ["edit", "create"], deny, ignoreCase)]);
					if (blocked) return blocked;
					if (protectedPath(rel)) return null;
					const create = ask.redirectCreates?.[redirect++];
					hits.push(pathMatch(rel, [create ? "create" : "edit"], allow, ignoreCase));
				}
			}
			return allowed(hits);
		}
		case "write": {
			if (!ask.files.length) return null;
			const rels = ask.files.map((f) => ({
				...f,
				rel: insideRoot(f.path, root)
			}));
			const no = denied(rels.map((f) => f.rel ? pathMatch(f.rel, ["edit", "create"], deny, ignoreCase) : void 0));
			if (no) return no;
			if (rels.some((f) => !f.rel || protectedPath(f.rel))) return null;
			return allowed(rels.map((f) => pathMatch(f.rel, [f.create ? "create" : "edit"], allow, ignoreCase)));
		}
		case "fetch": {
			const host = ask.url === void 0 ? cleanHost(ask.host) : urlHost(ask.url);
			if (!host) return null;
			const match = (rules) => rules.find((s) => s.rule.kind === "fetch" && hostMatches(host, s.rule.pattern));
			return denied([match(deny)]) ?? allowed([match(allow)]);
		}
		case "search": {
			const match = (rules) => rules.find((s) => s.rule.kind === "search");
			return denied([match(deny)]) ?? allowed([match(allow)]);
		}
		case "mcp":
			if (!MCP_NAME.test(ask.server) || !MCP_NAME.test(ask.tool)) return null;
			return denied([mcpMatch(ask.server, ask.tool, deny)]) ?? allowed([mcpMatch(ask.server, ask.tool, allow)]);
		default: return null;
	}
}
function commandFolder(cwd, root) {
	if (!cwd.startsWith("/") || cwd.includes("\\") || cwd.split("/").includes("..")) return false;
	return cwd.replace(/\/+$/, "") === root.replace(/\/+$/, "") || insideRoot(cwd, root) !== null;
}
/**
* The files an allow decision lets the agent write, absolute, for the caller to check where links lead
* (`fs_inside`): an edit's files, a command's redirect targets.
*/
function writtenPaths(ask, root) {
	const abs = (p, base) => isWindowsPath(p) || p.startsWith("/") ? p : `${base.replace(/[\\/]+$/, "")}/${p}`;
	if (ask.kind === "write") return ask.files.map((f) => abs(f.path, root));
	if (ask.kind !== "command") return [];
	return (parseShell(ask.command) ?? []).flatMap((c) => c.redirects).filter((r) => !r.dup && r.dir === ">" && r.target && r.target.text !== "/dev/null").map((r) => abs(r.target.text, ask.cwd || root));
}
// app/utils/approvalInspect.ts
/**
* What the person's approval rules say to a request, with whole-file writes and redirects resolved against the file
* system. `inside` says for each project-relative path whether writing it would create it (true), change it (false), or
* cannot be told (null). A missing answer or a link leaves the request to the person. Used where the chat is shown
* (`agents/index.ts`) and, with nobody connected, in its environment (`chatRunner/runner.ts`).
*/
async function inspectAsk(ask, at) {
	const { cwd, mode, sets } = at;
	const manual = {
		ask: { kind: "other" },
		decision: null
	};
	if (!rulesApply(mode)) return manual;
	const decide = (request) => decideApproval(request, sets, cwd, mode);
	const decision = decide(ask);
	if (decision?.action === "deny") return {
		ask,
		decision
	};
	const paths = writtenPaths(ask, cwd);
	if (!paths.length) return {
		ask,
		decision
	};
	const rels = [];
	for (const path of paths) {
		if (path.split(/[\\/]/).includes("..")) return manual;
		const rel = insideRoot(path, cwd);
		if (!rel || protectedPath(rel)) return {
			ask,
			decision: null
		};
		rels.push(rel);
	}
	try {
		const creates = await at.inside(rels);
		if (creates.length !== rels.length || !creates.every((v) => typeof v === "boolean")) return manual;
		if (ask.kind === "write") ask = {
			...ask,
			files: ask.files.map((f, i) => ({
				...f,
				create: creates[i]
			}))
		};
		if (ask.kind === "command") ask = {
			...ask,
			redirectCreates: creates
		};
		return {
			ask,
			decision: decide(ask)
		};
	} catch {
		return manual;
	}
}
// app/chatRunner/runner.ts
function createRunner(deps) {
	let i = 0;
	let begun = false;
	let ended = false;
	let run = null;
	let ready = false;
	let idle = false;
	let rules = {
		project: [],
		global: []
	};
	let usage = null;
	/** Actions done already: one sent again because its answer was lost is only acknowledged. */
	const done = /* @__PURE__ */ new Set();
	/** What waits for the person, and tasks still running: said again to a device that comes back. */
	const asked = /* @__PURE__ */ new Map();
	const tasks = /* @__PURE__ */ new Map();
	/** Approvals whose rules are being looked at. */
	const looking = /* @__PURE__ */ new Set();
	let finish;
	const finished = new Promise((resolve) => finish = resolve);
	let working = false;
	const say = (line) => {
		const active = begun && !ended && (tasks.size > 0 || !idle && !asked.size);
		if (active !== working) {
			working = active;
			deps.working?.(active);
		}
		deps.write(JSON.stringify({
			i: ++i,
			...line
		}));
	};
	const emit = (e) => {
		if (ended) return;
		switch (e.type) {
			case "approval":
				approve(e);
				return;
			case "question":
				asked.set(e.id, e);
				break;
			case "approval-cancelled":
				looking.delete(e.id);
				asked.delete(e.id);
				break;
			case "task-start":
				tasks.set(e.id, e);
				break;
			case "task-end":
				tasks.delete(e.id);
				break;
			case "answered":
				idle = true;
				break;
			case "resume":
				idle = false;
				break;
			case "workdir":
				folder = e.path;
				break;
			case "usage":
				usage = e;
				break;
			case "turn-end":
				ended = true;
				if (usage) say({ e: usage });
				say({
					e,
					at: Date.now()
				});
				finish();
				return;
		}
		if ((e.type === "text-delta" || e.type === "tool-start") && !e.agent) idle = false;
		say({ e });
	};
	/** The folder the rules' paths are checked against: the agent may move into a worktree. */
	let folder = "";
	let mode = "ask";
	async function approve(e) {
		looking.add(e.id);
		const at = folder;
		const found = await inspectAsk(e.ask, {
			mode,
			sets: rules,
			cwd: at,
			inside: async (paths) => deps.inside(at, paths)
		}).catch(() => ({
			ask: { kind: "other" },
			decision: null
		}));
		if (!looking.delete(e.id) || ended) return;
		const moved = at !== folder;
		const event = {
			...e,
			ask: moved ? { kind: "other" } : found.ask
		};
		if (found.decision && !moved) {
			say({ e: {
				...event,
				decided: found.decision
			} });
			run?.respondApproval(e.id, found.decision.action === "allow");
			return;
		}
		asked.set(e.id, event);
		say({ e: event });
	}
	const steerReady = () => {
		if (ready || ended) return;
		ready = true;
		say({ ready: true });
	};
	function begin(b) {
		if (begun) return;
		begun = true;
		rules = b.rules;
		folder = b.options.cwd;
		mode = b.options.mode;
		deps.began(b.device);
		say({ by: b.device });
		try {
			const adapter = deps.adapters[b.agent];
			if (!adapter) throw new Error(`Unknown agent "${b.agent}"`);
			run = adapter.run({
				...b.options,
				remote: true,
				spawn: deps.spawnFor(b.agent, b),
				emit,
				onSteerReady: steerReady
			});
		} catch (err) {
			emit({
				type: "turn-end",
				status: "error",
				error: err instanceof Error ? err.message : String(err)
			});
		}
	}
	async function act(a) {
		switch (a.do) {
			case "approval":
				if (!asked.delete(a.id)) return;
				say({
					settled: a.id,
					allow: a.allow
				});
				run?.respondApproval(a.id, a.allow);
				return;
			case "answer":
				if (!asked.delete(a.id)) return;
				say({
					settled: a.id,
					allow: !!a.answers
				});
				run?.answerQuestion?.(a.id, a.answers);
				return;
			case "steer": {
				const ok = !ended && !!run?.steer && await run.steer(a.input).catch(() => false);
				if (ok) idle = false;
				say({
					steered: a.n,
					ok
				});
				return;
			}
			case "interrupt": return run?.interrupt();
			case "wrapUp": return run?.wrapUp?.();
			case "stopTask": return run?.stopTask?.(a.id);
			case "taskOutput":
				say({
					output: a.n,
					text: await run?.taskOutput?.(a.id).catch(() => null) ?? null
				});
				return;
			case "rules":
				rules = a.rules;
				return;
			case "hello":
				if (ended) return;
				for (const e of tasks.values()) say({ e });
				if (ready) say({ ready: true });
				if (idle) say({ e: { type: "answered" } });
				for (const e of asked.values()) say({ e });
				return;
			case "bye": return deps.bye();
		}
	}
	return {
		finished,
		take(line) {
			let m;
			try {
				m = JSON.parse(line);
			} catch {
				return;
			}
			if (!m || typeof m !== "object" || typeof m.n !== "string") return;
			say({ ack: m.n });
			if (done.has(m.n)) return;
			done.add(m.n);
			if (m.v === 1 && m.options && typeof m.options === "object") begin(m);
			else if (typeof m.do === "string") act(m);
		},
		heldBy: (device) => say({ by: device }),
		terminate: () => emit({
			type: "turn-end",
			status: "stopped"
		}),
		fail: (error) => emit({
			type: "turn-end",
			status: "error",
			error
		})
	};
}
// app/chatRunner/main.ts
/**
* The chat runner as a program (`protocol.ts` has the design), started by the detached run script in the agent user's
* environment, in the chat's folder:
*
*   node ~/.local/share/mango/chat/runner-<hash>.mjs
*
* Its folder is the run's (`~/.cache/mango/runs/$MANGO_RUN`), where it keeps beside the script's own files:
*   by     the device that has the run (`claim.sh` changes it)
*   held   touched while that device says it is there
*   keep   the run's output may not have been read to its end yet: the run script leaves the folder longer
*
* Standard input holds a provider's key in its first line: it stays in this process's memory and the CLI's
* environment, and nothing here logs what it reads. Built into one file by `scripts/build-chat-runner.ts`.
*/
/** Nothing to run arrived: the connection that started this went before it could say what. */
var BEGIN_WAIT_MS = 3e5;
/** After the turn: how long a connected device has to say it saved the end, and the CLI to close by itself. */
var BYE_WAIT_MS = 1e4;
/** How often another device having taken the run is looked for. */
var LOOK_MS = 3e3;
var tag = process.env.MANGO_RUN ?? "";
var dir = /^[A-Za-z0-9-]{1,64}$/.test(tag) ? join(homedir(), ".cache", "mango", "runs", tag) : null;
var file = (name) => join(dir, name);
var touch = (name) => {
	if (!dir) return;
	try {
		const t = /* @__PURE__ */ new Date();
		utimesSync(file(name), t, t);
	} catch {
		try {
			writeFileSync(file(name), "");
		} catch {}
	}
};
var readBy = () => {
	try {
		return dir ? readFileSync(file("by"), "utf8").trim() : "";
	} catch {
		return "";
	}
};
var children = /* @__PURE__ */ new Set();
/** End a CLI and what it started: each leads its own process group. */
var end = (child, signal) => {
	if (!child.pid) return;
	try {
		process.kill(-child.pid, signal);
	} catch {
		child.kill(signal);
	}
};
var handoff = {
	v: 1,
	providers: {}
};
/** Lines of a stream, split as bytes come: a character may be cut in two. */
function eachLine(stream, line, ended) {
	if (!stream) return;
	let parts = [];
	stream.setEncoding("utf8");
	stream.on("data", (d) => {
		const pieces = String(d).split("\n");
		while (pieces.length > 1) {
			parts.push(pieces.shift());
			line(parts.join("").replace(/\r$/, ""));
			parts = [];
		}
		if (pieces[0]) parts.push(pieces[0]);
	});
	stream.on("end", () => {
		if (parts.length) line(parts.join(""));
		ended?.();
	});
}
function spawnFor(agent, provider, cwd, scrub) {
	return async (cliArgs, handlers, extra) => {
		let env = { ...process.env };
		let args = cliArgs;
		if (provider) {
			const p = handoff.providers[provider];
			if (!p) throw new Error("The provider's key did not arrive in the environment. Send the message again.");
			const with_ = providerSpawn(process.env, p);
			env = with_.env;
			args = [...cliArgs, ...with_.args];
			if (scrub) env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB = "1";
		}
		const child = spawn(agent, args, {
			cwd,
			env: {
				...env,
				...extra
			},
			stdio: [
				"pipe",
				"pipe",
				"pipe"
			],
			detached: true
		});
		children.add(child);
		let over = false;
		/** Both streams are read to their end before the exit is told. */
		const closed = (code) => {
			if (over) return;
			over = true;
			children.delete(child);
			handlers.onExit?.(code);
		};
		child.on("error", (e) => {
			handlers.onStderr?.(e.code === "ENOENT" ? `${agent}: command not found` : `Could not start ${agent}: ${e.message}`);
			closed(127);
		});
		child.on("close", closed);
		child.on("exit", (code) => setTimeout(closed, 2e3, code).unref());
		child.stdin.on("error", () => {});
		eachLine(child.stdout, (l) => {
			if (l) handlers.onLine(l);
		});
		eachLine(child.stderr, (l) => {
			if (l) handlers.onStderr?.(l);
		});
		return {
			write: async (line) => {
				child.stdin.write(`${line}\n`);
			},
			closeStdin: async () => {
				child.stdin.end();
			},
			kill: async () => {
				if (over) return;
				end(child, "SIGTERM");
				setTimeout(() => {
					if (!over) end(child, "SIGKILL");
				}, 5e3).unref();
			}
		};
	};
}
/** `creation` in `src-tauri/src/files.rs`: links and hard links are never followed. */
function inside(root, rel) {
	let path = root;
	const parts = rel.split("/");
	for (const [i, part] of parts.entries()) {
		path = join(path, part);
		let meta;
		try {
			meta = lstatSync(path);
		} catch (e) {
			return e.code === "ENOENT" ? true : null;
		}
		if (i === parts.length - 1) return meta.isFile() && meta.nlink === 1 ? false : null;
		if (!meta.isDirectory()) return null;
	}
	return null;
}
var by = "";
var said = () => {};
var goodbye = new Promise((resolve) => said = resolve);
var inhibitor;
function inhibit(what) {
	try {
		const child = spawn("systemd-inhibit", [
			"--no-ask-password",
			`--what=${what}`,
			"--who=Mango",
			"--why=An agent is working",
			"/bin/cat"
		], { stdio: [
			"pipe",
			"ignore",
			"ignore"
		] });
		inhibitor = child;
		child.on("error", () => {});
		child.stdin.on("error", () => {});
		child.once("close", (code) => {
			if (inhibitor !== child) return;
			inhibitor = void 0;
			if (what === "sleep" && code === 1) inhibit("idle");
		});
	} catch {}
}
var runner = createRunner({
	working(active) {
		if (active) inhibit("sleep");
		else {
			inhibitor?.stdin?.end();
			inhibitor = void 0;
		}
	},
	write(line) {
		const bytes = Buffer.from(`${line}\n`);
		let at = 0;
		while (at < bytes.length) try {
			at += writeSync(1, bytes, at);
		} catch (e) {
			if (e.code !== "EAGAIN") throw e;
		}
	},
	adapters: {
		claude: claudeAdapter,
		codex: codexAdapter,
		opencode: opencodeAdapter
	},
	spawnFor: (agent, b) => spawnFor(agent, b.provider, b.options.cwd, b.options.mode !== "auto"),
	inside: (root, paths) => paths.map((p) => inside(root, p)),
	began(device) {
		clearTimeout(waiting);
		by = device;
		if (!dir) return;
		writeFileSync(file("by.tmp"), `${device}\n`);
		renameSync(file("by.tmp"), file("by"));
		touch("held");
		touch("keep");
	},
	bye() {
		if (dir) rmSync(file("keep"), { force: true });
		said();
	}
});
var waiting = setTimeout(() => runner.fail("The message did not reach the environment. Send it again."), BEGIN_WAIT_MS);
var first = true;
eachLine(process.stdin, (line) => {
	if (first && line.includes("\"providers\"") && !line.includes("\"options\"")) {
		first = false;
		handoff = parseHandoff(line);
		return;
	}
	first = false;
	if (line.startsWith("{\"do\":\"hold\"")) {
		try {
			if (JSON.parse(line).device === by) touch("held");
		} catch {}
		return;
	}
	runner.take(line);
});
setInterval(() => {
	touch("alive");
	if (dir) try {
		const t = /* @__PURE__ */ new Date();
		utimesSync(dir, t, t);
	} catch {}
}, 6e4);
setInterval(() => {
	const now = readBy();
	if (now && by && now !== by) {
		by = now;
		runner.heldBy(now);
	}
}, LOOK_MS);
var terminated = false;
for (const sig of [
	"SIGTERM",
	"SIGINT",
	"SIGHUP"
]) process.on(sig, () => {
	if (terminated) return;
	terminated = true;
	for (const c of children) end(c, "SIGTERM");
	runner.terminate();
});
process.on("uncaughtException", (e) => {
	console.error(e);
	runner.fail(`The agent's run failed: ${e.message}`);
});
process.on("unhandledRejection", (e) => {
	console.error(e);
});
await runner.finished;
var deadline = Date.now() + BYE_WAIT_MS;
if (!terminated) {
	await Promise.race([goodbye, new Promise((r) => setTimeout(r, BYE_WAIT_MS))]);
	while (children.size && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
}
for (const c of children) end(c, "SIGTERM");
if (children.size) await new Promise((r) => setTimeout(r, 1e3));
for (const c of children) end(c, "SIGKILL");
process.exit(0);
export {};
