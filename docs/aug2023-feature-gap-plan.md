# Second comparison with the August 2023 ChatGPT: missing features and plan

Date: 2026-12-02
Baseline: main dir `revival/july-2023` @ `158fcba` (after the restoration and packaging commit)
Method: code inventory (routes, UI copy, shortcuts, settings), checking the running site at 3083 in a browser, and the August 2023 ChatGPT release notes and contemporary press coverage.

> Unlike [ui-restoration-notes.md](ui-restoration-notes.md) (which covered **UI fidelity** in the Code Interpreter main flow), this document looks at whether **features** exist, comparing against the ChatGPT Plus web app as of August 2023.

## 0. Evidence and confidence labels

| Label | Meaning |
| --- | --- |
| [Official] | OpenAI release notes / official blog, or contemporary press coverage quoting them directly |
| [Observed] | Observed in the running 3083 site or found in the code during this session |
| [Memory·High/Medium/Low] | Recollection of the 2023 interface, with no screenshot or bundle evidence in hand; needs evidence before implementing |

The local `archives/chatgpt-source-watch` only reaches the **2023-07-07** build, and the upstream CHANGELOG now starts in 2024-01, so there is no August build to cite.

## 1. Summary

- **The Code Interpreter main flow is essentially complete**: uploads (≤10 files, drag and drop, paste), Working/Calculating chips, Show work, inline images, sandbox downloads, automatic restart on expiry, Stop/Continue/Regenerate, version switching, AI titles, sharing, feedback, comparison prompts, Custom instructions, keyboard shortcuts — all present and tested.
- **What's missing is mostly "around the conversation"**:
  1. One officially announced feature from the August 3 update — **Suggested replies** — is not implemented at all;
  2. **Data controls** is missing *Chat history & training* (the history-off mode) and *Delete account*, and export is a single JSON file rather than the 2023 zip package;
  3. **Error messages** are passed straight through from the backend (e.g. the full `docker.sock` error the user hit this time), whereas in 2023 the page showed only a short sentence plus Regenerate;
  4. **The difference between Free and Plus** isn't sharp enough: Free accounts can also see Beta features, and the GPT-4 menu lacks the "50 messages every 3 hours" cap note and the over-cap prompt;
  5. Smaller items: the ⌘⇧⌫ delete-chat shortcut, the "?" menu items (Help & FAQ / Release notes / Terms & policies), the late-August rename to Advanced Data Analysis, the "stay logged in longer" change, and the developer links at the bottom of the plugin store.
- **Subjective estimate**: Code Interpreter main flow ≈ 95%; full-site **features** ≈ 85%; most of the remaining 15% is Data controls, Suggested replies and the error/limit states.

## 2. August 2023 feature baseline (by date)

| Date | Change | Evidence | Project status |
| --- | --- | --- | --- |
| 2023-04-25 | Chat history & training toggle (no history kept when off) | [Memory·High] | ❌ Missing |
| 2023-05 | Shared links (create, update, manage) | [Memory·High] | ✅ |
| 2023-07-06 | Code Interpreter opened to all Plus users (Beta toggle) | [Memory·High] | ✅ |
| 2023-07-20 | Custom instructions (Plus Beta) | [Official] | ✅ |
| 2023-08-03 | **Prompt examples** on new chats | [Official] | ✅ |
| 2023-08-03 | **Suggested replies** ("go deeper" follow-up suggestions) | [Official] | ❌ Missing |
| 2023-08-03 | **GPT-4 by default** (Plus remembers the last model) | [Official] | ✅ |
| 2023-08-03 | **Multiple file uploads** (Code Interpreter, up to 10) | [Official, the number "10" is only in secondary sources] | ✅ |
| 2023-08-03 | **Stay logged in longer** (2-week forced logout removed) | [Official, secondary coverage] | ⚠️ Default 7-day session |
| 2023-08-03 | **Keyboard shortcuts** (⌘/ shows the list) | [Official] | ⚠️ Missing "Delete chat" |
| 2023-08-10 | Custom instructions opened to Free users | [Official, secondary coverage] | ✅ (Free can use it) |
| ~2023-08-28 | Code Interpreter renamed **Advanced Data Analysis** (alongside the Enterprise launch) | [Memory·Medium-High] | ❌ No switch |
| Throughout | GPT-4 cap of 50 messages / 3 hours, with the copy in the menu | [Memory·High] | ❌ Missing |
| Throughout | Data export (zip containing chat.html / conversations.json, etc.) | [Memory·Medium-High] | ⚠️ JSON only |
| Throughout | Delete account | [Memory·High] | ❌ Missing |

**Deliberately excluded (not from that period, so not added)**: Browse with Bing (offline 2023-07-03 to 09-27), voice and image input (09-25), DALL·E 3 (October), interactive charts, GPTs / Explore, archive, chat search, Memory, interface language Alpha (September), Enterprise admin console. Permanent differences (Söhne font, official logo and help center) are as described in the earlier document.

## 3. Feature-by-feature comparison [Observed]

| Area | Already present | Missing / differs |
| --- | --- | --- |
| Login | Welcome page, Log in / Sign up, Demo account | — (local accounts: wording "Revival account" kept deliberately) |
| Home | Centered ChatGPT PLUS, 2×2 prompt examples by mode | — |
| Model switch | GPT-3.5 / GPT-4, hover menu with three items, lock for Free | GPT-4 description lacks "GPT-4 currently has a cap of 50 messages every 3 hours" |
| Composer | FilePlus upload, 10-file limit, drag and drop, paste, progress ring, send color by model | Upload limit 20 MB (512 MB at the time; local resource choice) |
| Message stream | Interleaved parts, Working/Calculating, Show work, cursor, Stop/Continue/Regenerate, `‹1/2›`, copy, 👍👎 + feedback modal, comparison prompt | **No Suggested replies**; **errors passed through raw** |
| Sidebar | Date groups, typed AI titles, inline rename / share / delete, Upgrade to Plus | No "Chat history is off" state |
| Account menu | My plan, Custom instructions, Settings & Beta, Clear conversations, Log out | Clear conversations duplicates Settings → General [Memory·Medium] |
| Settings · General | Theme, Clear all chats | — |
| Settings · Beta | Original copy, two toggles | **Free accounts can also see this tab** (it was Plus-only then) |
| Settings · Data controls | Shared links management, Export | **Missing Chat history & training and Delete account**; export is JSON with no confirmation |
| "?" menu | Backend & prompt info, Keyboard shortcuts | Missing Help & FAQ / Release notes / Terms & policies |
| Shortcuts | 7 of them | Missing **Delete chat ⌘⇧⌫** |
| Plugins | Store (Popular/New/All/Installed, search), up to 3 enabled | No "Develop your own plugin" / "Install an unverified plugin" / "About plugins" at the bottom of the store |
| Shared page | Read-only, Continue this conversation | — |
| Sessions | 7-day TTL | "Stay logged in longer" from August suggests a longer default |

## 4. Gap list and how to implement each

### F0: high frequency, visible in nearly every conversation

**G1 · Suggested replies** [Official, appearance Memory·Medium]
- Behavior: after the latest assistant reply finishes, show 2–3 short follow-up questions above the composer (same style as the prompt cards, one line each); clicking one sends it as the user's message; disappears once the user types or sends; not shown in history replay or on the shared page.
- Implementation:
  - Server: in the `finally` block where the title is generated, add `generateSuggestions(chat)` (use `config.models.gpt35`, ≤200 tokens, 10 s timeout, output a JSON array; on failure skip silently) and emit an SSE `suggestions {messageId, items}` event.
  - Types: add `suggestions?: string[]` to `Message` so the last assistant message keeps its suggestions after a refresh.
  - Frontend: a new `SuggestedReplies` component that reuses the `PromptExamplesGrid` entry animation; render only when `!busy && last assistant message completed && draft === ""`.
  - Switch: `SUGGESTED_REPLIES=on|off` (default on); hide in Code Interpreter mode while a session is in error.
- Acceptance: suggestions appear after a reply finishes and a click sends; title and suggestions don't block each other; upstream request counts in `tests/stateless`, `tool-breaker` exclude this request (same as the title request).

**G2 · 2023-style error messages + code interpreter availability check** [Observed + Memory·Medium-High]
- Current state: `answer.error` reaches the page verbatim (e.g. the full Docker dial error), which differs a lot from the 2023 experience and reveals backend paths.
- 2023 behavior: a short red sentence + Regenerate button inside the message, e.g. "Something went wrong…", "network error", and "The message you submitted was too long…" for over-length input.
- Implementation:
  - New `server/errors.ts`: classify errors as `upstream | network | rate_limited | too_long | sandbox_unavailable | sandbox_busy | unknown`; every class maps to one short user-facing sentence (2023-style wording, but **without** pointing at OpenAI's help center — replace with "check the Backend page").
  - The `failure` event gets `{code, error, detail}`; the frontend shows `error` by default, with `detail` collapsed under "Details" (kept for debugging).
  - `sandbox_unavailable` (socket missing / daemon not running): add a status dot in the Backend page's "Code interpreter" row, and show the startup command `colima start -p july2023-revival` there; `/api/bootstrap` gains `sandboxHealthy`, so when it's down the CI mode still lets you send but shows a gray notice up front instead of red text after the fact.
  - Optional: `npm start` checks Docker on startup and prints a one-line warning to the terminal when it's unreachable.
- Acceptance: with Colima stopped, the page shows only one line + Details + Regenerate; Backend shows "stopped" and the startup command; after starting it, Regenerate succeeds. Protocol fixture tests cover the classification.

**G3 · Chat history & training (history-off mode)** [Memory·High]
- Behavior: Settings → Data controls toggle (on by default). When off: new chats aren't shown in the sidebar, which instead shows "Chat History is off for this browser." + an "Enable chat history" button; such chats are kept for 30 days and then deleted (in 2023 they were deleted after 30 days and not used for training).
- Implementation: add `historyEnabled` to user settings (stored server-side, scoped by owner); new chats get `ephemeral: true` when off; `listVisible` filters them out; `cleanup()` purges ephemeral chats past 30 days (configurable `EPHEMERAL_RETENTION_DAYS`); turning it back on doesn't recover old ephemeral chats. "Training" has no real meaning locally — explain in the Backend page that it controls local retention only.
- Acceptance: with it off, sending a message doesn't add it to the sidebar but the current page keeps working; after a refresh it's gone; the cleanup unit test covers the 30-day purge.

### F1: obvious, but not every-time

**G4 · Delete account** [Memory·High]
- Data controls adds "Delete account → Delete"; the confirmation modal requires typing the account email and `DELETE` before the button enables; deletes the user, chats, files, shares, and the sandbox container. The Demo account shows it as disabled with a "not available for demo account" hint.
- Server: `DELETE /api/account` (CSRF + re-check that the email matches); store gains `deleteUser(owner)` with a transaction.

**G5 · Export data in the 2023 format** [Memory·Medium-High]
- Click Export → confirmation modal "Request data export" (explaining what's included; locally a direct download instead of email) → download `chatgpt-export-YYYY-MM-DD.zip` containing: `chat.html` (self-contained read-only HTML of all conversations), `conversations.json`, `message_feedback.json`, `model_comparisons.json`, `shared_conversations.json`, `user.json`.
- Implementation: write a zip in store mode (Node 24's `zlib.crc32` is enough, no new dependency); field names map from our types, no need to copy the 2023 schema byte for byte.

**G6 · Delete chat ⌘⇧⌫** [Memory·Medium-High]
- Add to the keydown handler and the shortcuts list; it opens the same delete confirmation as the sidebar (no silent deletion).

**G7 · "?" help menu items** [Memory·Medium]
- Add Help & FAQ (opens a local help page: the user-facing part of START.md), Release notes (local modal: the 2023 timeline from section 2 + this project's version history), Terms & policies (project license and non-official disclaimer). Keep Backend & prompt info and Keyboard shortcuts. Never link to or imitate pages on OpenAI's domains.

**G8 · Free / Plus distinction and GPT-4 cap** [Memory·High]
- Beta features tab shown only for Plus; on downgrade to Free, Code Interpreter and Plugins modes fall back to Default (logic already present, check it).
- Add a second line to the GPT-4 menu description: "GPT-4 currently has a cap of 50 messages every 3 hours."
- Simulated cap (**off by default**, `SIMULATE_GPT4_CAP=50/3h`): when exceeded, show the 2023 prompt (current cap reached, try again after a given time, "Use default model" button to switch to 3.5). Count in SQLite on a sliding window.

**G9 · Stay logged in longer** [Official]
- `SESSION_TTL_HOURS` default 168 → 720 (30 days); update the "Session access expires" copy in Data controls; note it in DEPLOY.md.

**G10 · Plugin store bottom links** [Memory·Medium]
- At the bottom of the store: "About plugins" (local explanation), "Develop your own plugin" (links to the plugin section of local docs), "Install an unverified plugin" (modal: enter a domain → shows "This project supports only built-in plugins"). Pagination: add 8 per page with `‹ 1 2 ›` once there are more than 8 plugins.

### F2: evidence-dependent / version switching

**G11 · Version-date switch (August 3 / late-August)** [Memory·Medium-High]
- Add "Interface version" to the Backend page: `August 3` (default, Code Interpreter) / `August 29` (Advanced Data Analysis). Affects: the GPT-4 menu item, the `Model:` header, the Beta toggle name, Show work hover text, and the footer version string. One `uiVersion` constant drives everything; no code is forked.

**G12 · Leftovers from the previous round (still lacking evidence)**: mobile hamburger icon, message column width breakpoints, "Regenerate" vs "Regenerate response", whether the footer still had "Free Research Preview." in August, whether the expanded Show work view has a title bar, whether Clear conversations was still in the account menu. Leave them until evidence is found.

## 5. Phased plan

| Phase | Contents | Estimate | Depends on |
| --- | --- | --- | --- |
| **D · States and limits** ✅ 2026-12-02 | G2 errors + availability, G6 shortcut, G8 Beta gating + cap copy + simulated cap, G9 sessions | 1 day | None |
| **E · Conversation enhancements** ✅ 2026-12-02 | G1 Suggested replies, G3 history-off mode | 1.5–2 days | G2's failure event structure |
| **F · Data and account** | G4 delete account, G5 zip export, G7 help menu, G10 plugin store links | 1.5 days | G3 (export must include ephemeral chats) |
| **G · Version and pixels** | G11 version switch, G12 items with evidence | 0.5–1 day + evidence gathering | Evidence from section 6 |

For each phase: `npm test` + `npm run build` + browser verification on 3083 (Free and Plus accounts each walked through), and add a "Section 11: Phase D–G implementation record" to `docs/ui-restoration-notes.md`.

## 6. Evidence still needed

1. ~~**Suggested replies** look and position~~ — resolved 2026-12-03: launch-day screenshot by Dharmesh Shah (https://x.com/dharmesh/status/1686959157390331904) shows two bordered cards on the left of the Regenerate row, Regenerate on the right. See ui-restoration-notes §13.
2. Exact copy for the sidebar and banner when Chat history is off.
3. The full item list in the August "?" menu.
4. The exact date of the Advanced Data Analysis rename and the copy at each spot.
5. Exact wording of the over-cap GPT-4 prompt (around July–August).
6. The file list in the export zip (2023 community posts).

Items without evidence get "recalled, not verified" written next to them in the docs, rather than claiming they match.

## 7. Sources

- [Search Engine Journal: 6 new ChatGPT features include prompt examples, file uploads](https://www.searchenginejournal.com/6-new-chatgpt-features-include-prompt-examples-file-uploads/493240/)
- [Android Headlines: Major ChatGPT update — suggested replies, keyboard shortcuts](https://www.androidheadlines.com/2023/08/major-chatgpt-update-suggested-replies-keyboard-shortcuts.html)
- [Tom's Guide: ChatGPT just got 5 big upgrades](https://www.tomsguide.com/news/chatgpt-just-got-5-big-upgrades-and-one-were-not-sure-about)
- [BGR: 6 big ChatGPT updates were just released](https://bgr.com/tech/6-big-chatgpt-updates-were-just-released-heres-what-you-need-to-know)
- [OpenAI: Custom instructions for ChatGPT](https://openai.com/blog/custom-instructions-for-chatgpt)
- [OpenAI Help: ChatGPT release notes](https://help.openai.com/chatgpt-release-notes) (the current page; the August 2023 entries need checking against an archived copy)
