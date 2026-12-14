window.__ModuleLoader__.load({
	id: "@deepseek-ai/dsh-client-ui-workspace",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let _deepseek_ai_dsh_client_store = require("@deepseek-ai/dsh-client-store");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let _deepseek_ai_cordis = require("@deepseek-ai/cordis");
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		//#region src/client/contract/slots.ts
		/**
		* Bind the row's render occurrence into the entries' `useMenuOpenState` hook:
		* the owner supplies its open-state pair as the occurrence's `hookContext`,
		* and the hook hands that pair back.
		* @param _standard - framework standard props (unused).
		* @param state - the menu's open-state pair from the render occurrence.
		* @returns the hook the entry calls.
		*/
		const menuOpenStateFactory = (_standard, state) => () => state;
		//#endregion
		//#region src/client/shortcuts.ts
		/**
		* Create the private browser request source shared by commands and controls.
		* @returns observable state and its complete mutation callbacks.
		*/
		function createWorkspaceShortcutControls() {
			const state = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)({
				searchRequest: 0,
				addRequested: false,
				directoryBusy: false,
				renameTarget: null
			});
			return {
				state,
				search: () => {
					state.set({
						...state.getSnapshot(),
						searchRequest: state.getSnapshot().searchRequest + 1
					});
				},
				add: () => {
					state.set(state.getSnapshot().directoryBusy ? state.getSnapshot() : {
						...state.getSnapshot(),
						addRequested: true
					});
				},
				closeAdd: () => {
					state.set({
						...state.getSnapshot(),
						addRequested: false
					});
				},
				directoryBusy: (busy) => {
					state.set({
						...state.getSnapshot(),
						directoryBusy: busy
					});
				},
				rename: (sessionId, currentTitle) => {
					state.set({
						...state.getSnapshot(),
						renameTarget: {
							sessionId,
							currentTitle
						}
					});
				},
				closeRename: () => {
					state.set({
						...state.getSnapshot(),
						renameTarget: null
					});
				}
			};
		}
		/**
		* Register navigation commands against the existing workspace owner.
		* Rename requires a nonblank main Conversation with no modal obscuring it.
		* @param ctx - plugin context with the shortcut, locale, and model services.
		* @param navigation - session creation and forking from the pointer controls' navigation service.
		* @param controls - browser-owned opening requests.
		* @param archiveSession - shared archive action, including running-work confirmation and notices.
		* @param reportForkFailure - publish a classified failure through the frame-wide notice channel.
		*/
		function installWorkspaceShortcuts(ctx, navigation, controls, archiveSession, reportForkFailure) {
			const t = ctx.locale.bind("workspace");
			const current = () => Object.values(ctx.sessions.list.getSnapshot().byId).find((row) => (row.retainedBy.mainView ?? 0) > 0);
			const addReason = () => ctx.slots.entries("sidebar.workspaces.directoryFlow").length === 0 ? t("shortcut.noPicker") : controls.state.getSnapshot().directoryBusy ? t("shortcut.directoryBusy") : null;
			const register = (id, label, aliases, code, modifiers, webModifiers, resolve) => {
				ctx.effect(() => ctx.shortcuts.register({
					id,
					label,
					aliases,
					defaults: {
						"desktop:macos": {
							code,
							modifiers
						},
						"desktop:windows": {
							code,
							modifiers
						},
						"desktop:linux": {
							code,
							modifiers
						},
						"web:macos": {
							code,
							modifiers: webModifiers
						},
						"web:windows": {
							code,
							modifiers: webModifiers
						}
					},
					regions: ["page", "editable"],
					modals: [],
					resolve
				}), `ui-workspace: ${id}`);
			};
			register("session.new", () => t("session.new"), ["new session", "new chat"], "KeyN", ["primary"], ["primary", "alt"], () => ({
				status: "handled",
				run: () => {
					navigation.startSession();
				}
			}));
			register("session.search", () => t("search.sessions.aria"), ["search sessions"], "KeyK", ["primary"], ["primary", "alt"], () => ({
				status: "handled",
				run: controls.search
			}));
			register("workspace.add", () => t("workspace.add"), ["add workspace", "open folder"], "KeyO", ["primary"], ["primary", "alt"], () => {
				const reason = addReason();
				return reason === null ? {
					status: "handled",
					run: controls.add
				} : {
					status: "blocked",
					reason
				};
			});
			register("session.rename", () => t("rename.session.title"), ["rename session"], "KeyG", ["primary", "alt"], ["primary", "alt"], (context) => {
				const target = current();
				return target === void 0 || target.blank || context.modal !== null || ctx.layout.panelInfo.getSnapshot().activePanelId !== null ? {
					status: "blocked",
					reason: t("shortcut.noSession")
				} : {
					status: "handled",
					run: () => {
						controls.rename(target.id, target.title?.trim() ?? "");
					}
				};
			});
			register("session.fork", () => t("menu.fork"), ["fork session"], "KeyF", ["primary", "alt"], ["primary", "shift"], () => {
				const target = current();
				if (target === void 0) return {
					status: "blocked",
					reason: t("shortcut.noSession")
				};
				if (target.blank) return {
					status: "blocked",
					reason: t("shortcut.noCompletedTurn")
				};
				return {
					status: "handled",
					run: () => {
						navigation.forkSession(target.id).catch((error) => {
							const unavailable = error instanceof Error && error.name === "SessionForkError" && error.rpcError.code === "session/fork-unavailable";
							reportForkFailure(unavailable ? "unavailable" : "failed");
							if (!unavailable) console.warn("session fork rejected:", error);
						});
					}
				};
			});
			register("session.archive", () => t("menu.archiveSession"), ["archive session"], "KeyA", ["primary", "shift"], ["primary", "alt"], () => {
				const target = current();
				return target === void 0 ? {
					status: "blocked",
					reason: t("shortcut.noSession")
				} : {
					status: "handled",
					run: () => {
						archiveSession(target.id);
					}
				};
			});
		}
		//#endregion
		//#region ../../util/values/src/partial-json.ts
		/**
		* Lazily scanned view of one JSON object's top-level fields, built from text
		* that may still be streaming or from an already parsed object. Nothing is
		* scanned until a reader asks; the view remembers every question it answered
		* and reports changed answers when the owner refreshes for publication.
		* Used for model tool-call arguments: a row reads the fields it
		* cares about at whatever granularity it displays, at every stage of the call.
		* @module @deepseek-ai/dsh-util-values/src/partial-json
		*/
		const SIMPLE_ESCAPES = {
			"\"": "\"",
			"\\": "\\",
			"/": "/",
			b: "\b",
			f: "\f",
			n: "\n",
			r: "\r",
			t: "	"
		};
		const CONTENT_ESCAPE = /[\\\u0000-\u001f]/u;
		function isWhitespace(c) {
			return c === " " || c === "\n" || c === "\r" || c === "	";
		}
		function isHex(c) {
			return c >= "0" && c <= "9" || c >= "a" && c <= "f" || c >= "A" && c <= "F";
		}
		(class PartialArguments {
			/** The view of a call with no arguments available. */
			static EMPTY = PartialArguments.fromObject({});
			/**
			* View finished argument text without scanning it until a reader asks.
			* @param text - the complete argument JSON text.
			* @returns a sealed view.
			*/
			static fromText(text) {
				const view = new PartialArguments();
				view.append(text);
				view.sealed = true;
				return view;
			}
			/**
			* View an already parsed argument payload, such as a PTC dispatch object.
			* @param value - the parsed argument value.
			* @returns a sealed view; a non-object payload has no fields.
			*/
			static fromObject(value) {
				const view = new PartialArguments();
				view.object = typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
				view.sealed = true;
				return view;
			}
			/**
			* The source: text so far or a parsed object, plus whether it can still grow.
			* These are the only enumerable fields, so two views over the same source
			* compare equal structurally however far each has been read.
			*/
			chunks = [];
			object;
			sealed = false;
			#ends = [];
			#size = 0;
			#consumed = 0;
			#mode = "root";
			#escape = false;
			#keyStart = 0;
			#keyEscaped = false;
			#key = "";
			#current = null;
			#nestedEnds = [];
			#nestedInString = false;
			#invalidAt;
			#invalidValue = false;
			#entries = /* @__PURE__ */ new Map();
			#order = [];
			#reads = /* @__PURE__ */ new Map();
			/** Whether this view rejects further appends; does not scan text or register reads. */
			get isSealed() {
				return this.sealed;
			}
			/** Whether indexing or a content read found invalid JSON; unread value contents are not validated. */
			get invalid() {
				this.scan();
				return this.#mode === "invalid" || this.#invalidValue;
			}
			/**
			* Retain streamed argument text without scanning or comparing observed answers.
			* @param fragment - the text following every fragment appended before.
			*/
			append(fragment) {
				if (this.sealed) throw new Error("PartialArguments: cannot append to a sealed view");
				if (fragment.length === 0) return;
				this.chunks.push(fragment);
				this.#size += fragment.length;
				this.#ends.push(this.#size);
			}
			/**
			* Reconcile a streamed prefix with authoritative complete text without joining the fragments.
			* @param text - the final argument text, which replaces missing or conflicting deltas.
			* @returns this view sealed with its caches retained when every character matches; otherwise a new sealed view.
			*/
			settle(text) {
				if (this.object !== void 0 || text.length !== this.#size) return PartialArguments.fromText(text);
				let offset = 0;
				for (const chunk of this.chunks) {
					if (!text.startsWith(chunk, offset)) return PartialArguments.fromText(text);
					offset += chunk.length;
				}
				this.chunks = text.length === 0 ? [] : [text];
				this.#ends = text.length === 0 ? [] : [text.length];
				this.sealed = true;
				return this;
			}
			/**
			* Compare observed answers and advance their publication baseline. Unread views remain unscanned.
			* @returns whether any observed answer changed since its first read or the preceding refresh.
			*/
			refresh() {
				if (this.#reads.size === 0) return false;
				this.scan();
				let changed = false;
				let completions = false;
				for (const read of this.#reads.values()) {
					if (read.completion) {
						completions = true;
						continue;
					}
					changed = this.refreshRead(read) || changed;
				}
				if (completions) {
					for (const read of this.#reads.values()) if (read.completion) changed = this.refreshRead(read) || changed;
				}
				if (this.sealed) this.#reads.clear();
				return changed;
			}
			refreshRead(read) {
				const now = read.answer();
				if (Object.is(now, read.last)) return false;
				read.last = now;
				return true;
			}
			/**
			* Check whether no further fields can arrive.
			* @returns whether the outer object closed, indexing failed, or the view is sealed; unread values are not validated.
			*/
			closed() {
				return this.remember("closed", "", () => this.closedNow());
			}
			/**
			* List discovered fields in first-appearance order.
			* @returns top-level keys seen so far, in first-appearance order.
			*/
			keys() {
				return this.remember("keys", "", () => this.keysNow(), (keys) => keys.length);
			}
			/**
			* Check whether a top-level field has appeared.
			* @param key - argument name.
			* @returns whether the field has appeared (a string opened or another value began).
			*/
			has(key) {
				return this.remember("has", key, () => this.hasNow(key));
			}
			/**
			* Check whether a field's closing delimiter has arrived, without validating its contents.
			* @param key - argument name.
			* @returns whether its delimiter arrived and no content reader has reported an error for this value.
			*/
			complete(key) {
				return this.remember("complete", key, () => this.completeNow(key));
			}
			/**
			* Read string length without materializing its text.
			* @param key - argument name.
			* @param options - change granularity for a streaming string.
			* @returns decoded UTF-16 length of the string field so far; undefined when absent or not a string.
			*/
			stringLength(key, options) {
				const step = Math.max(1, Math.floor(options?.step ?? 1));
				const offset = options?.offset ?? 0;
				return this.remember(`length:${step}:${offset}`, key, () => this.lengthNow(key), (length) => length === void 0 ? void 0 : Math.ceil((length + offset) / step));
			}
			/**
			* Check a string against a decoded UTF-16 length limit without materializing it.
			* @param key - argument name.
			* @param maxLength - decoded UTF-16 limit, floored to at least zero.
			* @returns whether the string is longer than the limit; false when absent or not a string.
			*/
			stringExceeds(key, maxLength) {
				const limit = Math.max(0, Math.floor(maxLength));
				return this.remember(`exceeds:${limit}`, key, () => (this.lengthNow(key, limit + 1) ?? 0) > limit);
			}
			/**
			* Read a decoded string, including a streaming prefix.
			* @param key - argument name.
			* @returns the string field's decoded text so far; undefined when absent or not a string.
			*/
			text(key) {
				return this.remember("text", key, () => this.textNow(key));
			}
			/**
			* Read at most the first decoded UTF-16 units of a string.
			* @param key - argument name.
			* @param maxLength - maximum decoded UTF-16 length, floored to at least one.
			* @returns the bounded string prefix; undefined when absent or not a string.
			*/
			textPrefix(key, maxLength) {
				const limit = Math.max(1, Math.floor(maxLength));
				return this.remember(`prefix:${limit}`, key, () => this.textPrefixNow(key, limit));
			}
			/**
			* Read a completed non-string argument.
			* @param key - argument name.
			* @returns the parsed non-string value once it closed; undefined while open, absent, or a string.
			*/
			value(key) {
				return this.remember("value", key, () => this.valueNow(key));
			}
			/** Answer a question and, on a streaming view, remember it for change detection. */
			remember(kind, key, read, comparison) {
				this.scan();
				const result = read();
				if (!this.sealed) {
					const id = `${kind}/${key}`;
					if (!this.#reads.has(id)) this.#reads.set(id, {
						completion: kind === "complete",
						answer: comparison === void 0 ? read : () => comparison(read()),
						last: comparison === void 0 ? result : comparison(result)
					});
				}
				return result;
			}
			closedNow() {
				return this.sealed || this.#mode === "closed" || this.#mode === "invalid";
			}
			keysNow() {
				return this.object === void 0 ? this.#order : Object.keys(this.object);
			}
			hasNow(key) {
				return this.object === void 0 ? this.#entries.has(key) : Object.hasOwn(this.object, key);
			}
			completeNow(key) {
				if (this.object !== void 0) return Object.hasOwn(this.object, key);
				const entry = this.#entries.get(key);
				return entry !== void 0 && entry.end >= 0 && (entry.kind === "string" ? entry.invalidAt === void 0 : !entry.invalid);
			}
			lengthNow(key, limit = Number.POSITIVE_INFINITY) {
				if (this.object !== void 0) {
					const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
					return typeof field === "string" ? field.length : void 0;
				}
				const entry = this.#entries.get(key);
				if (entry?.kind !== "string") return void 0;
				if (entry.text !== void 0 && entry.text.at === entry.end) return entry.text.length;
				const read = entry.length ??= {
					at: entry.start,
					length: 0,
					text: ""
				};
				this.readString(entry, read, limit, false);
				return read.length;
			}
			textNow(key) {
				if (this.object !== void 0) {
					const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
					return typeof field === "string" ? field : void 0;
				}
				const entry = this.#entries.get(key);
				if (entry?.kind !== "string") return void 0;
				if (entry.text === void 0 && entry.end >= 0 && entry.needsDecoding && entry.invalidAt === void 0) {
					let text;
					try {
						text = JSON.parse(`"${this.slice(entry.start, entry.end)}"`);
					} catch (_error) {}
					if (text !== void 0) entry.text = {
						at: entry.end,
						length: text.length,
						text
					};
				}
				const read = entry.text ??= {
					at: entry.start,
					length: 0,
					text: ""
				};
				this.readString(entry, read, Number.POSITIVE_INFINITY, true);
				return read.text;
			}
			textPrefixNow(key, maxLength) {
				if (this.object !== void 0) {
					const field = Object.hasOwn(this.object, key) ? this.object[key] : void 0;
					return typeof field === "string" ? field.slice(0, maxLength) : void 0;
				}
				const entry = this.#entries.get(key);
				if (entry?.kind !== "string") return void 0;
				const prefixes = entry.prefixes ??= /* @__PURE__ */ new Map();
				let read = prefixes.get(maxLength);
				if (read === void 0) {
					read = {
						at: entry.start,
						length: 0,
						text: ""
					};
					prefixes.set(maxLength, read);
				}
				this.readString(entry, read, maxLength, true);
				return read.text;
			}
			valueNow(key) {
				if (this.object !== void 0) {
					if (!Object.hasOwn(this.object, key)) return void 0;
					const field = this.object[key];
					return typeof field === "string" ? void 0 : field;
				}
				const entry = this.#entries.get(key);
				if (entry?.kind !== "value" || entry.end < 0 || entry.invalid) return void 0;
				if (entry.parsed === void 0) try {
					entry.parsed = JSON.parse(this.slice(entry.start, entry.end));
				} catch (_error) {
					entry.invalid = true;
					this.#invalidValue = true;
				}
				return entry.parsed;
			}
			chunkAt(at) {
				let low = 0;
				let high = this.#ends.length;
				while (low < high) {
					const mid = low + high >>> 1;
					if (this.#ends[mid] <= at) low = mid + 1;
					else high = mid;
				}
				return low;
			}
			/** Materialize only a requested range, never the cumulative source. */
			slice(start, end) {
				if (start >= end) return "";
				const first = this.chunkAt(start);
				const last = this.chunkAt(end - 1);
				const base = first === 0 ? 0 : this.#ends[first - 1];
				if (first === last) return this.chunks[first].slice(start - base, end - base);
				const parts = [this.chunks[first].slice(start - base)];
				for (let i = first + 1; i < last; i++) parts.push(this.chunks[i]);
				parts.push(this.chunks[last].slice(0, end - this.#ends[last - 1]));
				return parts.join("");
			}
			readString(entry, read, limit, materialize) {
				const end = Math.min(entry.end < 0 ? this.#consumed : entry.end, entry.invalidAt ?? Number.POSITIVE_INFINITY, this.#invalidAt ?? Number.POSITIVE_INFINITY);
				if (!entry.needsDecoding) {
					const length = Math.min(end - read.at, limit - read.length);
					if (length <= 0) return;
					if (materialize) read.text += this.slice(read.at, read.at + length);
					read.at += length;
					read.length += length;
					return;
				}
				let chunkIndex = this.chunkAt(read.at);
				while (read.at < end && read.length < limit) {
					const base = chunkIndex === 0 ? 0 : this.#ends[chunkIndex - 1];
					const chunk = this.chunks[chunkIndex];
					const remaining = chunk.slice(read.at - base, Math.min(chunk.length, end - base));
					const boundary = remaining.search(CONTENT_ESCAPE);
					const length = Math.min(boundary < 0 ? remaining.length : boundary, limit - read.length);
					if (length > 0) {
						if (materialize) read.text += remaining.slice(0, length);
						read.at += length;
						read.length += length;
						if (read.at === base + chunk.length) chunkIndex++;
						continue;
					}
					const type = remaining.length > 1 ? remaining[1] : read.at + 1 < end ? this.chunks[chunkIndex + 1][0] : void 0;
					let decoded;
					let width = 2;
					if (remaining[0] === "\\" && type === void 0 && entry.end < 0) return;
					if (remaining[0] === "\\" && type === "u") {
						const hex = this.slice(read.at + 2, Math.min(end, read.at + 6));
						let valid = true;
						for (let i = 0; i < hex.length; i++) if (!isHex(hex[i])) valid = false;
						if (valid) {
							if (hex.length < 4 && entry.end < 0) return;
							if (hex.length === 4) decoded = String.fromCharCode(Number.parseInt(hex, 16));
						}
						width = 6;
					} else if (remaining[0] === "\\" && type !== void 0) decoded = SIMPLE_ESCAPES[type];
					if (decoded === void 0) {
						entry.invalidAt = read.at;
						this.#invalidValue = true;
						return;
					}
					if (materialize) read.text += decoded;
					read.length++;
					read.at += width;
					while (chunkIndex < this.chunks.length && read.at >= this.#ends[chunkIndex]) chunkIndex++;
				}
			}
			/** Locate new field ranges without decoding or parsing their contents. */
			scan() {
				if (this.object !== void 0 || this.#consumed === this.#size) return;
				for (let i = this.chunkAt(this.#consumed); i < this.chunks.length && this.#invalidAt === void 0; i++) {
					const pending = this.chunks[i];
					const base = i === 0 ? 0 : this.#ends[i - 1];
					for (let index = this.#consumed - base; index < pending.length && this.#mode !== "invalid"; index++) {
						if (this.#mode === "string" || this.#mode === "nested" && this.#nestedInString) {
							const end = this.stringBoundary(pending, index);
							this.#consumed += end - index;
							index = end;
							if (index === pending.length) break;
						}
						this.step(pending[index], this.#consumed);
						this.#consumed++;
					}
				}
			}
			/** Only raw quotes and their preceding backslash runs can terminate a string. */
			stringBoundary(fragment, start) {
				let at = start;
				while (true) {
					const quote = fragment.indexOf("\"", at);
					const end = quote < 0 ? fragment.length : quote;
					if (this.#mode === "string") {
						const entry = this.#current;
						if (!entry.needsDecoding && CONTENT_ESCAPE.test(fragment.slice(at, end))) entry.needsDecoding = true;
					}
					let slashStart = end;
					while (slashStart > at && fragment[slashStart - 1] === "\\") slashStart--;
					const escaped = (end - slashStart) % 2 === 1 !== (slashStart === at && this.#escape);
					this.#escape = quote < 0 && escaped;
					if (quote < 0 || !escaped) return end;
					at = quote + 1;
				}
			}
			step(c, at) {
				switch (this.#mode) {
					case "root":
						if (isWhitespace(c)) return;
						if (c === "{") {
							this.#mode = "key-or-end";
							return;
						}
						this.fail();
						return;
					case "key-or-end":
						if (isWhitespace(c)) return;
						if (c === "}") {
							this.#mode = "closed";
							return;
						}
						if (c === "\"") {
							this.beginKey(at);
							return;
						}
						this.fail();
						return;
					case "key-only":
						if (isWhitespace(c)) return;
						if (c === "\"") {
							this.beginKey(at);
							return;
						}
						this.fail();
						return;
					case "key":
						this.stepKey(c, at);
						return;
					case "colon":
						if (isWhitespace(c)) return;
						if (c === ":") {
							this.#mode = "value";
							return;
						}
						this.fail();
						return;
					case "value":
						this.beginValue(c, at);
						return;
					case "string": {
						const entry = this.#current;
						entry.end = at;
						this.#current = null;
						this.#mode = "comma-or-end";
						return;
					}
					case "scalar":
						this.stepScalar(c, at);
						return;
					case "nested":
						this.stepNested(c, at);
						return;
					case "comma-or-end":
						if (isWhitespace(c)) return;
						if (c === ",") {
							this.#mode = "key-only";
							return;
						}
						if (c === "}") {
							this.#mode = "closed";
							return;
						}
						this.fail();
						return;
					case "closed":
						if (isWhitespace(c)) return;
						this.fail();
						return;
					/* v8 ignore next 2 -- scan() stops stepping once the view is invalid. */
					case "invalid": return;
					/* v8 ignore next 2 -- Every scanner mode has a handler above. */
					default: assertNever(this.#mode);
				}
			}
			fail() {
				this.#invalidAt = this.#consumed;
				this.#mode = "invalid";
				this.#current = null;
			}
			beginKey(at) {
				this.#mode = "key";
				this.#keyStart = at + 1;
				this.#keyEscaped = false;
				this.#escape = false;
			}
			stepKey(c, at) {
				if (c < " ") {
					this.fail();
					return;
				}
				if (this.#escape) {
					this.#escape = false;
					return;
				}
				if (c === "\\") {
					this.#escape = true;
					this.#keyEscaped = true;
					return;
				}
				if (c !== "\"") return;
				const raw = this.slice(this.#keyStart, at);
				if (this.#keyEscaped) try {
					this.#key = JSON.parse(`"${raw}"`);
				} catch (_error) {
					this.fail();
					return;
				}
				else this.#key = raw;
				this.#mode = "colon";
			}
			open(entry) {
				if (!this.#entries.has(this.#key)) this.#order.push(this.#key);
				this.#entries.set(this.#key, entry);
				this.#current = entry;
			}
			beginValue(c, at) {
				if (isWhitespace(c)) return;
				if (c === "\"") {
					this.open({
						kind: "string",
						start: at + 1,
						end: -1,
						needsDecoding: false,
						invalidAt: void 0,
						length: void 0,
						text: void 0,
						prefixes: void 0
					});
					this.#escape = false;
					this.#mode = "string";
					return;
				}
				if (c === "}" || c === "," || c === ":" || c === "]") {
					this.fail();
					return;
				}
				this.open({
					kind: "value",
					start: at,
					end: -1,
					parsed: void 0,
					invalid: false
				});
				if (c === "{" || c === "[") {
					this.#mode = "nested";
					this.#nestedEnds = [c === "{" ? "}" : "]"];
					this.#nestedInString = false;
					this.#escape = false;
					return;
				}
				this.#mode = "scalar";
			}
			stepScalar(c, at) {
				if (c !== "," && c !== "}" && !isWhitespace(c)) return;
				this.closeValue(at);
				this.#mode = c === "," ? "key-only" : c === "}" ? "closed" : "comma-or-end";
			}
			stepNested(c, at) {
				if (this.#nestedInString) {
					this.#nestedInString = false;
					return;
				}
				if (c === "\"") {
					this.#nestedInString = true;
					return;
				}
				if (c === "{" || c === "[") {
					this.#nestedEnds.push(c === "{" ? "}" : "]");
					return;
				}
				if (c === "}" || c === "]") {
					if (this.#nestedEnds.pop() !== c) {
						this.fail();
						return;
					}
					if (this.#nestedEnds.length === 0) {
						this.closeValue(at + 1);
						this.#mode = "comma-or-end";
					}
				}
			}
			closeValue(end) {
				const entry = this.#current;
				entry.end = end;
				this.#current = null;
			}
		});
		//#endregion
		//#region ../../util/values/src/index.ts
		/**
		* Mark an unreachable closed-union branch.
		* @param value - impossible value; an unhandled typed variant fails at the call site.
		* @param context - optional switch-site label included in the failure message.
		* @returns never; a runtime value that escaped its type always throws.
		*/
		function assertNever(value, context) {
			const rendered = JSON.stringify(value) ?? String(value);
			throw new Error(`unreachable variant${context ? ` in ${context}` : ""}: ${rendered}`);
		}
		/**
		* Resolve the Workspace browser group that owns one Session.
		* @param workspaces - authoritative Workspace membership.
		* @param sessionId - Session whose browser group is required.
		* @returns owning Workspace id, or {@link UNGROUPED_KEY} when no Workspace accounts for it.
		*/
		function owningGroupKey(workspaces, sessionId) {
			return workspaces.find((workspace) => workspace.sessionIds.includes(sessionId))?.workspaceId ?? "";
		}
		function mainSessionId(list) {
			return Object.values(list.byId).find((session) => (session.retainedBy.mainView ?? 0) > 0)?.id;
		}
		/**
		* Project known account members by current Session recency.
		* @param sessionIds - authoritative account membership.
		* @param summaries - current Session summaries; members without a summary are omitted until it arrives.
		* @returns known members newest first, with Session identity as the deterministic tie-break.
		*/
		function orderByRecency(sessionIds, summaries) {
			return sessionIds.flatMap((id) => {
				const summary = summaries[id];
				if (summary === void 0) return [];
				return [{
					id,
					rank: summary.updatedAt
				}];
			}).sort((a, b) => {
				if (a.rank !== b.rank) return b.rank - a.rank;
				return a.id < b.id ? -1 : 1;
			}).map((member) => member.id);
		}
		/**
		* Reconcile a browser-local manual order with current account membership.
		* Saved entries retain their relative order; new ordinary members follow them by recency.
		* @param memberIds - authoritative account membership.
		* @param savedOrder - previously saved browser-local order.
		* @param summaries - current Session metadata; unknown new members wait for their summaries.
		* @param rowState - global pin and archive membership; only account members can supplement the order.
		* @returns saved relative positions plus missing members ordered by pin, recency, and archive status.
		*/
		function reconcileManualOrder(memberIds, savedOrder, summaries, rowState) {
			const members = new Map(memberIds.map((id) => [id, id]));
			const included = /* @__PURE__ */ new Set();
			const ordered = [];
			for (const key of savedOrder ?? []) {
				const id = members.get(key);
				if (id === void 0 || included.has(key)) continue;
				ordered.push(id);
				included.add(key);
			}
			const archived = new Set(rowState?.archivedSessionIds);
			const pins = [];
			for (const sessionId of rowState?.pinnedSessionIds ?? []) {
				const id = members.get(sessionId);
				if (id === void 0 || included.has(id) || archived.has(id) || summaries[id] === void 0) continue;
				pins.push(id);
				included.add(id);
			}
			const ordinary = [];
			const archives = [];
			for (const id of orderByRecency([...members.values()].filter((id) => !included.has(id)), summaries)) if (archived.has(id)) archives.push(id);
			else ordinary.push(id);
			return [
				...pins,
				...ordered,
				...ordinary,
				...archives
			];
		}
		/**
		* Ordinary sessions are visible; among blank sessions, only the current one
		* is visible. Subagent children use their parent header catalog; archived
		* sessions follow the archived filter, while their accounting slots remain
		* either way so unarchiving restores position.
		*/
		function sessionVisible(session, current, archived, archivedFilter) {
			if (session.origin === "subagent") return false;
			if (session.blank && session.id !== current) return false;
			switch (archivedFilter) {
				case "default": return !archived.has(session.id);
				case "show": return true;
				case "only": return archived.has(session.id);
				/* v8 ignore next 2 -- closed-union backstop; only reached if the filter is forged */
				default: return assertNever(archivedFilter);
			}
		}
		/**
		* Select complete flat-list membership, independently of archive visibility.
		* @param list - sessions list snapshot.
		* @returns known ordinary Session ids, including archives and only the current blank.
		*/
		function sessionMemberIds(list) {
			return visibleSessionIds(list, [], "show");
		}
		/**
		* Select visible flat-list members without deriving row presentation or ordering.
		* @param list - sessions list snapshot.
		* @param archivedSessionIds - registry-global archive set.
		* @param archivedFilter - archived-row visibility choice.
		* @returns known visible Session ids in list order, including ordinary forks and only the current blank.
		*/
		function visibleSessionIds(list, archivedSessionIds, archivedFilter) {
			const archived = new Set(archivedSessionIds);
			const current = mainSessionId(list);
			return list.ids.filter((id) => {
				const s = list.byId[id];
				return s !== void 0 && sessionVisible(s, current, archived, archivedFilter);
			});
		}
		//#endregion
		//#region src/client/stores.ts
		/**
		* The workspace browser's viewing store: the session-list grouping mode,
		* persisted across reloads. Module level exports the factory only (a
		* module-level handle would pin the store identity across plugin reloads);
		* register() receives the factory and the browser derives its PropsStore
		* share from the return type.
		*/
		/** Browser-local order account for the hierarchy-free flat Session list. */
		const FLAT_SESSION_ORDER_KEY = "__flat_session_order__";
		/** Copy read-only projections into the persisted mutable store representation. */
		function copySessionOrders(orders) {
			return Object.fromEntries(Object.entries(orders).map(([key, order]) => [key, [...order]]));
		}
		/**
		* Create the workspace browser viewing store handle.
		* @returns the store handle (spec + type + identity + factory in one).
		*/
		function createWorkspaceViewStore() {
			return (0, _deepseek_ai_dsh_client_store.defineStore)({
				init: () => ({
					groupBy: "workspace",
					orderBy: "updated",
					groupExpansion: {},
					sessionOrderByAccount: {},
					archivedFilter: "default"
				}),
				persist: "dsh.workspace.view.v5",
				actions: {
					setGroupBy: (d, mode) => {
						d.groupBy = mode;
					},
					setOrderBy: (d, mode, initialOrders) => {
						if (mode === d.orderBy) return;
						d.sessionOrderByAccount = mode === "manual" ? copySessionOrders(initialOrders) : {};
						d.orderBy = mode;
					},
					setGroupExpanded: (d, key, expanded) => {
						d.groupExpansion[key] = expanded;
					},
					retainAccountKeys: (d, workspaceKeys) => {
						const retained = new Set(workspaceKeys);
						d.groupExpansion = Object.fromEntries(Object.entries(d.groupExpansion).filter(([key]) => retained.has(key)));
						d.sessionOrderByAccount = Object.fromEntries(Object.entries(d.sessionOrderByAccount).filter(([key]) => retained.has(key)));
						delete d.sessionUpdatedAtByAccount;
					},
					syncSessionOrders: (d, orders) => {
						if (d.orderBy !== "manual") return;
						Object.assign(d.sessionOrderByAccount, copySessionOrders(orders));
					},
					setSessionOrder: (d, accountKey, order, initialOrders) => {
						if (d.orderBy === "updated") d.sessionOrderByAccount = copySessionOrders(initialOrders);
						else Object.assign(d.sessionOrderByAccount, copySessionOrders(initialOrders));
						d.orderBy = "manual";
						d.sessionOrderByAccount[accountKey] = [...order];
					},
					pinSessionOrder: (d, sessionId, accountKeys, source) => {
						const selected = new Set(accountKeys);
						d.sessionOrderByAccount = Object.fromEntries(Object.entries(source.members).map(([key, members]) => {
							const order = reconcileManualOrder(members, d.sessionOrderByAccount[key], source.summaries, source.rowState);
							return [key, selected.has(key) ? [sessionId, ...order.filter((id) => id !== sessionId)] : order];
						}));
					},
					setArchivedFilter: (d, filter) => {
						d.archivedFilter = filter;
					}
				}
			});
		}
		//#endregion
		//#region src/client/pin-order.ts
		/**
		* Every account's complete membership: each Workspace, Ungrouped, and the flat list.
		* @param workspaces - current Host Workspaces.
		* @param list - current Session list snapshot.
		* @param rowState - registry-global pin and archive sets.
		* @returns the order source for one pin write.
		*/
		function pinOrderSource(workspaces, list, rowState) {
			const accounted = new Set(workspaces.flatMap((workspace) => workspace.sessionIds));
			return {
				members: Object.fromEntries([
					...workspaces.map((workspace) => [workspace.workspaceId, workspace.sessionIds]),
					["", list.ids.filter((id) => list.byId[id] !== void 0 && !accounted.has(id))],
					[FLAT_SESSION_ORDER_KEY, sessionMemberIds(list)]
				]),
				summaries: list.byId,
				rowState
			};
		}
		/**
		* The accounts a pinned Session leads: its group (or Ungrouped) and the flat list.
		* @param workspaces - current Host Workspaces.
		* @param sessionId - the Session being pinned.
		* @returns the account keys `pinSessionOrder` fronts.
		*/
		function pinOrderAccounts(workspaces, sessionId) {
			return [owningGroupKey(workspaces, sessionId), FLAT_SESSION_ORDER_KEY];
		}
		//#endregion
		//#region src/client/navigation.ts
		/** Workspace archive and directory UI capability. */
		/** Structured directory failure exposed to directory UI consumers. */
		var DirectoryBrowseError = class extends Error {
			rpcError;
			name = "DirectoryBrowseError";
			/** @param rpcError - Host directory business failure. */
			constructor(rpcError) {
				super(`directory browse failed: ${rpcError.code}: ${rpcError.message}`);
				this.rpcError = rpcError;
			}
		};
		/** Implements Workspace archive and directory UI operations. */
		var UiWorkspaceService = class extends _deepseek_ai_cordis.Service {
			directoryPicker;
			workspaces;
			sessions;
			view;
			notify;
			/** The latest in-flight connection per Workspace; a request joins it only when both name the same preset. */
			connecting = /* @__PURE__ */ new Map();
			lifetime = new AbortController();
			selection = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)({}, { persist: { name: "dsh.sessions.current" } });
			mainReference;
			restorationNavigation;
			/**
			* @param ctx - Client root Context.
			* @param directoryPicker - the directory-picking Remote namespace.
			* @param workspaces - pure Workspace Controller.
			* @param sessions - pure Session Controller.
			* @param view - the browser's viewing-store write set (one instance shared with its registration).
			* @param notify - show one notice through the Workspace notice channel.
			*/
			constructor(ctx, directoryPicker, workspaces, sessions, view, notify) {
				super(ctx, "uiWorkspace");
				this.directoryPicker = directoryPicker;
				this.workspaces = workspaces;
				this.sessions = sessions;
				this.view = view;
				this.notify = notify;
				ctx.effect(() => {
					const stop = this.watchNavigation();
					return () => {
						stop();
						this.lifetime.abort();
						const reference = this.mainReference;
						this.mainReference = void 0;
						reference?.release();
					};
				}, "ui-workspace: Workspace navigation policy");
			}
			connectWorkspace(workspaceId, options = {}) {
				return this.connectBlank(workspaceId, options);
			}
			/**
			* @param reuse - preset for the reused or created blank.
			*/
			async connectBlank(workspaceId, reuse) {
				const workspace = this.workspaces.list.getSnapshot().items.find((item) => item.workspaceId === workspaceId);
				if (workspace === void 0) throw new Error(`uiWorkspace.connectWorkspace: unknown workspace ${workspaceId}`);
				const inflight = this.connecting.get(workspaceId);
				if (inflight !== void 0 && inflight.agentPreset === reuse.agentPreset) return inflight.attempt;
				const attempt = this.createInWorkspace(workspace, reuse).finally(() => {
					if (this.connecting.get(workspaceId)?.attempt === attempt) this.connecting.delete(workspaceId);
				});
				this.connecting.set(workspaceId, {
					agentPreset: reuse.agentPreset,
					attempt
				});
				return attempt;
			}
			/** Name the first reusable member blank; a requested preset also skips blanks listing another preset. */
			createInWorkspace(workspace, options) {
				const archived = this.workspaces.list.getSnapshot().archivedSessionIds;
				const sessions = this.sessions.list.getSnapshot();
				const blank = sessions.ids.find((id) => {
					const summary = sessions.byId[id];
					const listed = summary?.projectionValues?.agentPreset;
					return summary !== void 0 && summary.blank && summary.cwd === workspace.path && workspace.sessionIds.includes(id) && !archived.includes(id) && (options.agentPreset === void 0 || typeof listed !== "string" || listed === options.agentPreset);
				});
				return this.createNamed({
					workspaceId: workspace.workspaceId,
					...blank === void 0 ? {} : { sessionId: blank },
					...options.agentPreset === void 0 ? {} : { agentPreset: options.agentPreset }
				});
			}
			/**
			* Create through the Host. A named blank the Host declined may still read as
			* blank from stale cached list metadata, which hides it from the Session tree;
			* its projections are reloaded so the row reflects its log.
			*/
			async createNamed(request) {
				const sessionId = await this.sessions.create(request);
				const named = request.sessionId;
				if (named !== void 0 && named !== sessionId) this.sessions.refreshProjections(named).catch((reason) => {
					console.warn("declined blank Session projection reload failed:", reason);
				});
				return sessionId;
			}
			/**
			* Reopen a saved blank Session under the preset its log recorded, or under
			* the Host default once that preset no longer activates. Listed values are
			* cached hints that can lag the log after an unclean Host exit, so the
			* Session's projections are reloaded before the preset is read; a Session
			* that still awaits a format migration reloads only those cached hints.
			*/
			async restoreBlank(workspaceId, sessionId) {
				await this.sessions.refreshProjections(sessionId);
				const recorded = this.sessions.list.getSnapshot().byId[sessionId]?.projectionValues?.agentPreset;
				const request = {
					workspaceId,
					sessionId
				};
				if (typeof recorded !== "string") return this.createNamed(request);
				try {
					return await this.createNamed({
						...request,
						agentPreset: recorded
					});
				} catch (error) {
					const code = sessionCreateErrorOf(error)?.rpcError.code;
					if (code !== "agent-preset/not-found" && code !== "agent-preset/invalid") throw error;
					return this.createNamed(request);
				}
			}
			openSession(target) {
				this.replaceMain(target, this.lifetime.signal, "reveal");
			}
			openWorkspace(workspaceId, beforeOpen, options = {}) {
				return this.openWorkspaceSession(workspaceId, beforeOpen, options);
			}
			async openWorkspaceSession(workspaceId, beforeOpen, reuse) {
				const navigation = AbortSignal.any([this.ctx.layout.beginNavigation(), this.lifetime.signal]);
				let sessionId;
				try {
					sessionId = await this.connectBlank(workspaceId, reuse);
				} catch (error) {
					if (!navigation.aborted) this.notify({
						kind: "createFailed",
						message: creationFailureMessage(error)
					});
					throw error;
				}
				if (navigation.aborted) return;
				this.replaceMain(sessionId, navigation, "reveal", beforeOpen);
			}
			async forkSession(sessionId, onCreated, options) {
				return this.sessions.fork({
					sessionId,
					increaseTitle: true,
					...onCreated === void 0 ? {} : { onCreated },
					...options?.allowMigration === void 0 ? {} : { allowMigration: options.allowMigration }
				});
			}
			startSession(workspaceId, options) {
				const { agentPreset, ...draft } = options ?? {};
				const draftOptions = options === void 0 ? void 0 : draft;
				const initializeDraft = draftOptions !== void 0 && (draftOptions.prompt !== void 0 || (draftOptions.whenDraftExists ?? (draftOptions.clearPreviousDraft === true ? "replace" : "keep")) === "replace");
				const workspace = this.workspaces.list.getSnapshot();
				const sessions = this.sessions.list.getSnapshot();
				const current = this.mainReference?.sessionId;
				const currentWorkspaceId = current === void 0 ? void 0 : workspace.items.find((item) => item.sessionIds.includes(current))?.workspaceId;
				const recent = workspace.phase === "ready" && sessions.phase === "ready" ? recentWorkspace(workspace.items, sessions.byId) : void 0;
				const target = workspaceId ?? currentWorkspaceId ?? recent;
				if (target === void 0) {
					if (initializeDraft) {
						this.notify({
							kind: "createFailed",
							message: this.ctx.locale.bind("workspace")("draft.workspaceRequired")
						});
						return;
					}
					this.clearMain();
					return;
				}
				this.openWorkspace(target, initializeDraft ? (id) => {
					const binding = this.sessions.binding(id);
					if (binding === void 0) this.draftPreparationFailed();
					this.prepareDraft(binding, draftOptions);
				} : void 0, agentPreset === void 0 ? {} : { agentPreset }).catch((reason) => {
					console.warn("new session failed:", reason);
				});
			}
			prepareDraft(binding, options) {
				const conversation = this.ctx.get("conversation");
				if (conversation === void 0) this.draftPreparationFailed();
				if (conversation.input.requestDraftInitialization(binding, options) === "blocked") this.draftPreparationFailed();
			}
			draftPreparationFailed() {
				const message = this.ctx.locale.bind("workspace")("draft.initializationFailed");
				this.notify({
					kind: "createFailed",
					message
				});
				throw new Error(message);
			}
			async archiveSession(sessionId, options = {}) {
				await this.workspaces.archiveSession(sessionId, options);
				if (this.mainReference?.sessionId === sessionId) this.clearMain();
			}
			async unarchiveSession(sessionId) {
				await this.workspaces.unarchiveSession(sessionId);
			}
			async pinSession(sessionId) {
				await this.workspaces.pinSession(sessionId);
				const { items, pinnedSessionIds, archivedSessionIds } = this.workspaces.list.getSnapshot();
				this.view.pinSessionOrder(sessionId, pinOrderAccounts(items, sessionId), pinOrderSource(items, this.sessions.list.getSnapshot(), {
					pinnedSessionIds,
					archivedSessionIds
				}));
			}
			async unpinSession(sessionId) {
				await this.workspaces.unpinSession(sessionId);
			}
			async pickDirectory() {
				const result = await this.directoryPicker.pick();
				if (!result.ok) throw new Error(`directory picker failed: ${result.error.message}`);
				return result.value;
			}
			async listDirectory(path, signal) {
				const result = await this.directoryPicker.list(path, signal);
				if (!result.ok) throw new DirectoryBrowseError(result.error);
				return result.value;
			}
			async createDirectory(path, name) {
				const result = await this.directoryPicker.createDirectory(path, name);
				if (!result.ok) throw new DirectoryBrowseError(result.error);
				return result.value;
			}
			whenAccess(workspaceId, action, callback) {
				const access = this.ctx.get("remoteAccess");
				/* v8 ignore next -- this plugin injects remoteAccess, so the service is active while uiWorkspace is reachable. */
				if (access === void 0) throw new Error("ui-workspace: whenAccess requires the remoteAccess service");
				return access.whenResourceAccess("workspace", workspaceId, action, callback);
			}
			watchNavigation() {
				let initial = "waiting";
				const reconcile = () => {
					if (this.lifetime.signal.aborted) return;
					if (this.clearArchivedCurrent()) return;
					if (initial !== "waiting" || this.restorationNavigation?.aborted === true) return;
					const workspace = this.workspaces.list.getSnapshot();
					const sessions = this.sessions.list.getSnapshot();
					if (workspace.phase !== "ready" || sessions.phase !== "ready") return;
					if (this.mainReference !== void 0) {
						initial = "done";
						return;
					}
					initial = "connecting";
					this.restoreSelection(workspace, sessions).then(() => {
						initial = "done";
					}, (reason) => {
						if (this.lifetime.signal.aborted) return;
						initial = "waiting";
						console.warn("initial Session restoration failed:", reason);
					});
				};
				const disposeWorkspaces = this.workspaces.list.subscribe(reconcile);
				const disposeSessions = this.sessions.list.subscribe(reconcile);
				reconcile();
				return () => {
					this.lifetime.abort();
					disposeSessions();
					disposeWorkspaces();
				};
			}
			async restoreSelection(workspaces, sessions) {
				const saved = this.selection.getSnapshot();
				if (saved.subagentAddress !== void 0) {
					this.replaceMain(saved.subagentAddress, this.lifetime.signal, "preserve");
					return;
				}
				const summary = saved.sessionId === void 0 ? void 0 : sessions.byId[saved.sessionId];
				const workspace = summary === void 0 ? void 0 : workspaces.items.find((item) => item.sessionIds.includes(summary.id));
				if (summary !== void 0 && (!summary.blank || workspace === void 0)) {
					this.replaceMain(summary.id, this.lifetime.signal, "preserve");
					return;
				}
				const navigation = AbortSignal.any([this.ctx.layout.beginNavigation(), this.lifetime.signal]);
				this.restorationNavigation = navigation;
				let sessionId;
				if (summary !== void 0 && workspace !== void 0 && summary.cwd === workspace.path && !workspaces.archivedSessionIds.includes(summary.id)) sessionId = await this.restoreBlank(workspace.workspaceId, summary.id);
				let target = workspace?.workspaceId ?? recentWorkspace(workspaces.items, sessions.byId);
				if (target === void 0 && workspaces.items.length === 0 && sessions.ids.length === 0) {
					const prepared = await this.initializeDefaultWorkspace(navigation);
					if (navigation.aborted) return;
					target = prepared?.workspaceId;
				}
				if (sessionId === void 0 && target !== void 0) sessionId = await this.connectWorkspace(target);
				if (sessionId !== void 0 && !navigation.aborted) this.replaceMain(sessionId, navigation, "preserve");
			}
			async initializeDefaultWorkspace(signal) {
				try {
					return await this.workspaces.initializeDefault(signal);
				} catch (_error) {
					if (!signal.aborted) this.notify({ kind: "defaultWorkspaceFailed" });
					return;
				}
			}
			/** @returns true when an archived current selection was cleared. */
			clearArchivedCurrent() {
				const current = this.mainReference?.sessionId;
				if (current === void 0 || !this.workspaces.list.getSnapshot().archivedSessionIds.includes(current)) return false;
				this.clearMain();
				return true;
			}
			clearMain() {
				const previous = this.mainReference;
				this.mainReference = void 0;
				this.selection.set({});
				previous?.release();
				this.ctx.layout.selectPanel(null);
			}
			replaceMain(target, signal, panel, beforeOpen) {
				signal.throwIfAborted();
				const reference = this.sessions.retain(target, { source: "mainView" });
				try {
					signal.throwIfAborted();
					beforeOpen?.(reference.sessionId);
					if (signal.aborted) {
						reference.release();
						return;
					}
					const subagentAddress = typeof target === "string" ? this.sessions.subagentAddress(reference.sessionId) : target;
					this.selection.set({
						sessionId: reference.sessionId,
						...subagentAddress === void 0 ? {} : { subagentAddress }
					});
				} catch (error) {
					reference.release();
					throw error;
				}
				const previous = this.mainReference;
				this.mainReference = reference;
				previous?.release();
				if (panel === "reveal") this.ctx.layout.selectPanel(null);
			}
		};
		/**
		* `error` as the Session Controller's creation failure, or undefined when it
		* is not one. Client plugin bundles do not share error-class identity, so the
		* name decides.
		*/
		function sessionCreateErrorOf(error) {
			return error instanceof Error && error.name === "SessionCreateError" ? error : void 0;
		}
		/**
		* The words a failed Session creation is reported in: a Host refusal keeps its
		* stable code and message; any other failure keeps its own message.
		*/
		function creationFailureMessage(error) {
			const refused = sessionCreateErrorOf(error);
			if (refused !== void 0) return `${refused.rpcError.code}: ${refused.rpcError.message}`;
			return error instanceof Error ? error.message : String(error);
		}
		/** Stable tie-breaking follows Host Workspace order. */
		function recentWorkspace(workspaces, sessions) {
			let selected;
			let selectedTime = Number.NEGATIVE_INFINITY;
			for (const workspace of workspaces) {
				let latest = Number.NEGATIVE_INFINITY;
				for (const sessionId of workspace.sessionIds) {
					const session = sessions[sessionId];
					if (session !== void 0) latest = Math.max(latest, session.updatedAt);
				}
				if (latest === Number.NEGATIVE_INFINITY) latest = Date.parse(workspace.createdAt);
				if (selected === void 0 || latest > selectedTime) {
					selected = workspace.workspaceId;
					selectedTime = latest;
				}
			}
			return selected;
		}
		//#endregion
		//#region \0dsh-css:/home/radxa/刻鱼鱼/deepseek-harness-master/packages/client/ui-workspace/src/client/rows/KeyuyuPond.module.css.mjs
		const css$3 = ".fVr1oa_root{box-sizing:border-box;height:100%;color:var(--dsw-text-primary,#1f1f1feb);flex-direction:column;gap:6px;padding:8px 10px 16px;font-size:13px;display:flex;overflow:auto}.fVr1oa_head{align-items:center;gap:6px;display:flex}.fVr1oa_title{letter-spacing:.04em;opacity:.8;flex:1;font-size:12px;font-weight:600}.fVr1oa_action{border:1px solid var(--dsw-border-subtle,#7f7f7f4d);color:inherit;cursor:pointer;background:0 0;border-radius:7px;padding:3px 9px;font-size:12px}.fVr1oa_action:hover{background:#7f7f7f24}.fVr1oa_search{box-sizing:border-box;border:1px solid var(--dsw-border-subtle,#7f7f7f47);width:100%;color:inherit;background:0 0;border-radius:7px;outline:none;padding:5px 8px;font-size:12px}.fVr1oa_fold{flex-direction:column;gap:1px;display:flex}.fVr1oa_foldHead{color:inherit;font:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:6px;align-items:center;gap:6px;padding:4px 6px;display:flex}.fVr1oa_foldHead:hover{background:#7f7f7f1f}.fVr1oa_caret{opacity:.7;width:12px;font-size:10px}.fVr1oa_foldName{text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0;overflow:hidden}.fVr1oa_count{opacity:.5;font-size:11px}.fVr1oa_itemWrap{flex-direction:column;display:flex}.fVr1oa_item{color:inherit;font:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:6px;align-items:baseline;gap:6px;padding:4px 6px 4px 24px;display:flex}.fVr1oa_item:hover{background:#7f7f7f1f}.fVr1oa_itemTitle{text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0;overflow:hidden}.fVr1oa_detail{border-left:2px solid #9c6eff80;flex-direction:column;gap:8px;margin:4px 0 8px 24px;padding:8px 10px;display:flex}.fVr1oa_detailTitle{font-size:13px;font-weight:600}.fVr1oa_sectionTitle{opacity:.85;font-size:12px;font-weight:600}.fVr1oa_sectionText{white-space:pre-wrap;margin-top:4px;font-size:13px;line-height:1.72}.fVr1oa_audio{width:100%;height:32px;margin-top:4px}.fVr1oa_hint{opacity:.55;font-size:11px;line-height:1.6}.fVr1oa_error{color:#d9534f;font-size:12px}";
		const tagId$3 = "@deepseek-ai/dsh-client-ui-workspace/KeyuyuPond.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$3) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "@deepseek-ai/dsh-client-ui-workspace";
			tag.dataset.pluginCss = tagId$3;
			tag.textContent = css$3;
			document.head.appendChild(tag);
		}
		var KeyuyuPond_module_css_default = {
			"action": "fVr1oa_action",
			"audio": "fVr1oa_audio",
			"caret": "fVr1oa_caret",
			"count": "fVr1oa_count",
			"detail": "fVr1oa_detail",
			"detailTitle": "fVr1oa_detailTitle",
			"error": "fVr1oa_error",
			"fold": "fVr1oa_fold",
			"foldHead": "fVr1oa_foldHead",
			"foldName": "fVr1oa_foldName",
			"head": "fVr1oa_head",
			"hint": "fVr1oa_hint",
			"item": "fVr1oa_item",
			"itemTitle": "fVr1oa_itemTitle",
			"itemWrap": "fVr1oa_itemWrap",
			"root": "fVr1oa_root",
			"search": "fVr1oa_search",
			"sectionText": "fVr1oa_sectionText",
			"sectionTitle": "fVr1oa_sectionTitle",
			"title": "fVr1oa_title"
		};
		//#endregion
		//#region src/client/rows/KeyuyuPond.tsx
		/**
		* 刻鱼鱼的鱼塘：左侧边栏 `sidebar.workspaces` 座位的新占用者。
		*
		* 会话树在这里让位：顶层是「日期」文件夹（当天默认展开），展开就是当天的
		* 视频列表；点一条就地展开它的四类总结与音频，不跳转、不调模型。
		*
		* 它只替换 `WorkspaceBrowser` 这一个渲染组件，`uiWorkspace` 服务、槽位声明、
		* 行操作列表都由本包原来的注册提供，所以聊天、轨迹这些依赖该服务的插件不受影响。
		*/
		/** 一条视频属于哪一天（抓回来的那天，取不到退回发布时间）。 */
		function pondDay(video) {
			const raw = video.createdAt !== void 0 && video.createdAt !== "" ? video.createdAt : Number(video.pubdate) > 0 ? /* @__PURE__ */ new Date(Number(video.pubdate) * 1e3) : void 0;
			const date = raw === void 0 ? void 0 : new Date(raw);
			if (date === void 0 || Number.isNaN(date.getTime())) return "未知日期";
			return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
		}
		/** 按天分组，保持传入顺序。 */
		function pondGroups(videos) {
			const order = [];
			const buckets = /* @__PURE__ */ new Map();
			for (const video of videos) {
				const day = pondDay(video);
				const bucket = buckets.get(day);
				if (bucket === void 0) {
					order.push(day);
					buckets.set(day, [video]);
				} else bucket.push(video);
			}
			return order.map((day) => ({
				day,
				items: buckets.get(day) ?? []
			}));
		}
		/** 读取宿主状态；失败时给出可读原因。 */
		async function loadPond(signal) {
			const payload = await (await fetch("/api/keyuyu/state", { signal })).json();
			if (payload.ok !== true) throw new Error(payload.error ?? "读取鱼塘失败");
			return payload.videos ?? [];
		}
		/**
		* 左侧鱼塘。
		* @param props - 座位所有者给的分享（这里只用到新会话入口）。
		* @returns 日期文件夹树。
		*/
		function KeyuyuPond(props) {
			const [videos, setVideos] = (0, react.useState)([]);
			const [query, setQuery] = (0, react.useState)("");
			const [collapsed, setCollapsed] = (0, react.useState)({});
			const [error, setError] = (0, react.useState)("");
			const reload = (0, react.useCallback)((signal) => {
				loadPond(signal).then((value) => setVideos(value)).catch((reason) => {
					if (signal.aborted) return;
					setError(reason instanceof Error ? reason.message : String(reason));
				});
			}, []);
			(0, react.useEffect)(() => {
				const controller = new AbortController();
				reload(controller.signal);
				const timer = setInterval(() => reload(controller.signal), 15e3);
				return () => {
					controller.abort();
					clearInterval(timer);
				};
			}, [reload]);
			const needle = query.trim().toLowerCase();
			const groups = pondGroups(videos).map((group) => ({
				day: group.day,
				items: needle === "" ? group.items : group.items.filter((video) => video.title.toLowerCase().includes(needle))
			})).filter((group) => group.items.length > 0);
			const today = pondDay({ createdAt: (/* @__PURE__ */ new Date()).toISOString() });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: KeyuyuPond_module_css_default.root,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: KeyuyuPond_module_css_default.head,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: KeyuyuPond_module_css_default.title,
							children: "鱼塘 v2"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: KeyuyuPond_module_css_default.action,
							onClick: () => {
								props.startSession();
							},
							children: "＋ 新会话"
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						className: KeyuyuPond_module_css_default.search,
						placeholder: "搜索标题",
						value: query,
						onChange: (event) => setQuery(event.target.value)
					}),
					error === "" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: KeyuyuPond_module_css_default.error,
						children: error
					}),
					groups.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: KeyuyuPond_module_css_default.hint,
						children: videos.length === 0 ? "鱼塘还是空的。" : "没有匹配的视频。"
					}) : null,
					groups.map((group) => {
						const isOpen = collapsed[group.day] === void 0 ? group.day === today : collapsed[group.day] === false;
						return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: KeyuyuPond_module_css_default.fold,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								className: KeyuyuPond_module_css_default.foldHead,
								onClick: () => setCollapsed((previous) => ({
									...previous,
									[group.day]: isOpen
								})),
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: KeyuyuPond_module_css_default.caret,
										children: isOpen ? "▾" : "▸"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: KeyuyuPond_module_css_default.foldName,
										children: group.day
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: KeyuyuPond_module_css_default.count,
										children: group.items.length
									})
								]
							}), isOpen ? group.items.map((video) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: KeyuyuPond_module_css_default.itemWrap,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: KeyuyuPond_module_css_default.item,
									title: video.title,
									onClick: () => {
										fetch("/api/keyuyu/select", {
											method: "POST",
											headers: { "content-type": "application/json" },
											body: JSON.stringify({ bvid: video.bvid })
										}).catch(() => {});
										try {
											window.dispatchEvent(new CustomEvent("keyuyu:open", { detail: { bvid: video.bvid } }));
										} catch {}
									},
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: KeyuyuPond_module_css_default.itemTitle,
										children: video.title
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: KeyuyuPond_module_css_default.count,
										children: video.status === "done" ? "已看" : "进行中"
									})]
								})
							}, video.bvid)) : null]
						}, group.day);
					})
				]
			});
		}
		//#endregion
		//#region \0dsh-css:/home/radxa/刻鱼鱼/deepseek-harness-master/packages/client/ui-workspace/src/client/rows/Rows.module.css.mjs
		const css$2 = ".SzwbbW_projectRow,.SzwbbW_sessionRow{border-radius:var(--dsw-radius-md);padding:0 8px;cursor:pointer;-webkit-user-select:none;user-select:none;color:var(--dsw-alias-label-primary);align-items:center;gap:6px;padding-inline-start:calc(8px + var(--dsh-workspace-indent,0px));display:flex}@media (hover:hover){.SzwbbW_projectRow:hover{background:var(--dsw-alias-interactive-bg-hover)}}.SzwbbW_sessionRow.SzwbbW_selected{background:var(--dsw-alias-interactive-bg-hover)}.SzwbbW_dragPreview{background:var(--dsw-specific-sidebar-fill)}.SzwbbW_searchResultRow{box-sizing:border-box;border-radius:var(--dsw-radius-lg);cursor:pointer;text-align:left;width:100%;min-height:48px;color:var(--dsw-alias-label-primary);background:0 0;border:none;flex-direction:column;align-items:stretch;padding:4px 8px;display:flex}@media (hover:hover){.SzwbbW_searchResultRow:hover{background:var(--dsw-alias-interactive-bg-hover)}}.SzwbbW_searchResultRow.SzwbbW_selected{background:var(--dsw-alias-interactive-bg-hover)}.SzwbbW_searchResultHeading{align-items:center;min-width:0;display:flex}.SzwbbW_searchResultTitle{text-overflow:ellipsis;white-space:nowrap;flex:0 auto;min-width:0;margin-left:4px;font-size:14px;line-height:20px;overflow:hidden}.SzwbbW_searchResultMeta{align-items:center;gap:6px;min-width:0;margin-left:20px;display:flex}.SzwbbW_searchResultWorkspace,.SzwbbW_searchResultSnippet{text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:17px;overflow:hidden}.SzwbbW_searchResultWorkspace{max-width:40%;color:var(--dsw-alias-label-tertiary);flex:none}.SzwbbW_searchResultWorkspace:only-child{max-width:100%}.SzwbbW_searchResultSnippet{min-width:0;color:var(--dsw-alias-label-secondary);flex:1}.SzwbbW_projectRow{box-sizing:border-box;align-items:center;height:34px}.SzwbbW_projectRow .SzwbbW_rowActions{height:20px}.SzwbbW_sessionRow{gap:0;height:32px}.SzwbbW_sessionRow .SzwbbW_title{margin:0 6px 0 4px}.SzwbbW_slot{width:16px;height:20px;color:var(--dsw-alias-label-tertiary);flex:none;justify-content:center;align-items:center;display:inline-flex}.SzwbbW_visuallyHidden{clip:rect(0 0 0 0);white-space:nowrap;width:1px;height:1px;position:absolute;overflow:hidden}.SzwbbW_folderActive{color:var(--dsw-alias-state-business-primary)}.SzwbbW_projectRow .SzwbbW_chevron{display:none}@media (hover:hover){.SzwbbW_projectRow:hover .SzwbbW_chevron{display:inline-flex}.SzwbbW_projectRow:hover .SzwbbW_folder{display:none}}.SzwbbW_arrow{transition:transform .15s var(--ds-ease-in-out)}.SzwbbW_arrowOpen{transform:rotate(90deg)}.SzwbbW_projectText{flex-direction:column;flex:1;gap:2px;min-width:0;display:flex}.SzwbbW_title{text-overflow:ellipsis;white-space:nowrap;min-width:0;font-size:14px;line-height:20px;overflow:hidden}.SzwbbW_renameInput{border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-button-elevated-fill);min-width:0;color:inherit;outline:none;padding:0 2px;font-size:14px;line-height:20px}.SzwbbW_sessionRow .SzwbbW_title{flex:1}.SzwbbW_sessionRow .SzwbbW_title[data-scrolled]{mask-image:linear-gradient(90deg,#0000,#000 12px)}.SzwbbW_sessionRow .SzwbbW_title[data-clipped]{mask-image:linear-gradient(270deg,#0000,#000 12px)}.SzwbbW_sessionRow .SzwbbW_title[data-scrolled][data-clipped]{mask-image:linear-gradient(90deg,#0000,#000 12px calc(100% - 12px),#0000)}.SzwbbW_meta{text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:20px;overflow:hidden}.SzwbbW_time{color:var(--dsw-alias-label-tertiary);flex:none;font-size:10px;line-height:16px}.SzwbbW_pinIndicator{width:16px;height:20px;color:var(--dsw-alias-label-caption);flex:none;justify-content:center;align-items:center;margin-left:6px;display:inline-flex}.SzwbbW_sessionRow.SzwbbW_archived .SzwbbW_title,.SzwbbW_searchResultRow.SzwbbW_archived .SzwbbW_searchResultTitle,.SzwbbW_searchResultRow.SzwbbW_archived .SzwbbW_searchResultWorkspace,.SzwbbW_searchResultRow.SzwbbW_archived .SzwbbW_searchResultSnippet{color:var(--dsw-alias-label-caption)}.SzwbbW_dot{flex:none}.SzwbbW_rowActions{flex:none;align-items:center;gap:15px;display:none}@media (hover:hover){.SzwbbW_projectRow:hover .SzwbbW_rowActions,.SzwbbW_searchResultRow:hover .SzwbbW_rowActions{display:inline-flex}}.SzwbbW_projectRow.SzwbbW_menuOpen .SzwbbW_rowActions{display:inline-flex}.SzwbbW_rowQuickActions{display:contents}.SzwbbW_searchResultHeading .SzwbbW_rowActions{margin-left:auto}.SzwbbW_rowResting{color:var(--dsw-alias-label-tertiary);flex:none;align-items:center;gap:6px;display:inline-flex}.SzwbbW_rowResting .SzwbbW_pinIndicator{margin-left:0}@media (hover:hover){.SzwbbW_sessionRow:hover{background:var(--dsw-alias-interactive-bg-hover)}.SzwbbW_sessionRow:hover .SzwbbW_rowActions,.SzwbbW_sessionRow.SzwbbW_menuOpen .SzwbbW_rowActions,html[data-input-modality=keyboard] .SzwbbW_sessionRow:focus-within .SzwbbW_rowActions{display:inline-flex}.SzwbbW_sessionRow:hover .SzwbbW_rowResting,.SzwbbW_sessionRow.SzwbbW_menuOpen .SzwbbW_rowResting,html[data-input-modality=keyboard] .SzwbbW_sessionRow:focus-within .SzwbbW_rowResting{display:none}.SzwbbW_sessionRow:hover .SzwbbW_title,.SzwbbW_sessionRow.SzwbbW_menuOpen .SzwbbW_title{text-overflow:clip}}@media (hover:none){.SzwbbW_projectRow .SzwbbW_rowActions,.SzwbbW_searchResultRow .SzwbbW_rowActions,.SzwbbW_sessionRow .SzwbbW_rowActions{display:inline-flex}.SzwbbW_sessionRow .SzwbbW_rowQuickActions{display:none}}.SzwbbW_projectRow.SzwbbW_menuOpen,.SzwbbW_sessionRow.SzwbbW_menuOpen{background:var(--dsw-alias-interactive-bg-hover)}.SzwbbW_sessionRow.SzwbbW_dropBefore,.SzwbbW_sessionRow.SzwbbW_dropAfter{position:relative}.SzwbbW_sessionRow.SzwbbW_dropBefore:before,.SzwbbW_sessionRow.SzwbbW_dropAfter:after{content:\"\";z-index:1;background:linear-gradient(55deg, transparent calc(50% - 1px), var(--dsw-alias-state-business-primary) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)) 0 0 / 5px 7px no-repeat, linear-gradient(125deg, transparent calc(50% - 1px), var(--dsw-alias-state-business-primary) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)) 0 5px / 5px 7px no-repeat, linear-gradient(var(--dsw-alias-state-business-primary) 0 0) 4px 5px / calc(100% - 4px) 2px no-repeat;pointer-events:none;height:12px;position:absolute;left:0;right:4px}.SzwbbW_sessionRow.SzwbbW_dropBefore:before{top:-7px}.SzwbbW_sessionRow.SzwbbW_dropAfter:after{bottom:-7px}.SzwbbW_hoverContent{flex-direction:column;gap:8px;display:flex}.SzwbbW_hoverTitle{color:#fff;overflow-wrap:break-word;font-size:14px;line-height:20px}.SzwbbW_hoverPath{color:#cfd3d6;word-break:break-all;font-size:12px;line-height:16px}.SzwbbW_hoverTime{color:#cfd3d6;font-size:12px;line-height:16px}.SzwbbW_hoverStatus{color:#adb2b8;align-items:center;gap:8px;font-size:12px;line-height:20px;display:flex}.SzwbbW_hoverArchived svg{flex-shrink:0;margin:0 -4px}.SzwbbW_iconButton{border-radius:var(--dsw-radius-xs);cursor:pointer;width:16px;height:16px;color:var(--dsw-alias-label-tertiary);background:0 0;border:none;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}@media (hover:hover){.SzwbbW_iconButton:hover{color:var(--dsw-alias-label-primary)}}.SzwbbW_chevron{color:var(--dsw-alias-label-caption)}@media (prefers-reduced-motion:reduce){.SzwbbW_arrow{transition:none;animation:none}}";
		const tagId$2 = "@deepseek-ai/dsh-client-ui-workspace/Rows.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$2) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "@deepseek-ai/dsh-client-ui-workspace";
			tag.dataset.pluginCss = tagId$2;
			tag.textContent = css$2;
			document.head.appendChild(tag);
		}
		var Rows_module_css_default = {
			"archived": "SzwbbW_archived",
			"arrow": "SzwbbW_arrow",
			"arrowOpen": "SzwbbW_arrowOpen",
			"chevron": "SzwbbW_chevron",
			"dot": "SzwbbW_dot",
			"dragPreview": "SzwbbW_dragPreview",
			"dropAfter": "SzwbbW_dropAfter",
			"dropBefore": "SzwbbW_dropBefore",
			"folder": "SzwbbW_folder",
			"folderActive": "SzwbbW_folderActive",
			"hoverArchived": "SzwbbW_hoverArchived",
			"hoverContent": "SzwbbW_hoverContent",
			"hoverPath": "SzwbbW_hoverPath",
			"hoverStatus": "SzwbbW_hoverStatus",
			"hoverTime": "SzwbbW_hoverTime",
			"hoverTitle": "SzwbbW_hoverTitle",
			"iconButton": "SzwbbW_iconButton",
			"menuOpen": "SzwbbW_menuOpen",
			"meta": "SzwbbW_meta",
			"pinIndicator": "SzwbbW_pinIndicator",
			"projectRow": "SzwbbW_projectRow",
			"projectText": "SzwbbW_projectText",
			"renameInput": "SzwbbW_renameInput",
			"rowActions": "SzwbbW_rowActions",
			"rowQuickActions": "SzwbbW_rowQuickActions",
			"rowResting": "SzwbbW_rowResting",
			"searchResultHeading": "SzwbbW_searchResultHeading",
			"searchResultMeta": "SzwbbW_searchResultMeta",
			"searchResultRow": "SzwbbW_searchResultRow",
			"searchResultSnippet": "SzwbbW_searchResultSnippet",
			"searchResultTitle": "SzwbbW_searchResultTitle",
			"searchResultWorkspace": "SzwbbW_searchResultWorkspace",
			"selected": "SzwbbW_selected",
			"sessionRow": "SzwbbW_sessionRow",
			"slot": "SzwbbW_slot",
			"time": "SzwbbW_time",
			"title": "SzwbbW_title",
			"visuallyHidden": "SzwbbW_visuallyHidden"
		};
		//#endregion
		//#region \0dsh-css:/home/radxa/刻鱼鱼/deepseek-harness-master/packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.module.css.mjs
		const css$1 = ".ZmdOVa_root{--dsh-session-list-edge-inset:var(--dsh-sidebar-inline-padding);--dsh-session-list-scrollbar-width:5px;--dsh-session-list-scrollbar-offset:2px;box-sizing:border-box;min-height:0;padding-right:var(--dsh-session-list-edge-inset);flex-direction:column;flex:1;display:flex}.ZmdOVa_root.ZmdOVa_rail{padding-right:0}.ZmdOVa_iconButton{border-radius:var(--dsw-radius-sm);cursor:pointer;width:28px;height:28px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}.ZmdOVa_iconButton:focus-visible,.ZmdOVa_searchButton:focus-visible,.ZmdOVa_clearButton:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}@media (hover:hover){.ZmdOVa_iconButton:hover{background:var(--dsw-alias-interactive-bg-hover)}}.ZmdOVa_viewOptionsMenu{min-width:200px}.ZmdOVa_sectionHeader{box-sizing:border-box;border-radius:var(--dsw-radius-md);height:36px;color:var(--dsw-alias-label-tertiary);flex:none;justify-content:flex-end;align-items:center;gap:4px;margin-bottom:4px;padding-left:4px;display:flex;overflow:hidden}.ZmdOVa_root:not(.ZmdOVa_rail) .ZmdOVa_sectionHeader{margin-top:2px;margin-right:-4px}.ZmdOVa_sectionLabel{white-space:nowrap;opacity:1;visibility:visible;min-width:0;max-width:45%;transition:max-width .18s var(--ds-ease-in-out), margin-right .18s var(--ds-ease-in-out), opacity .12s var(--ds-ease-in-out), transform .18s var(--ds-ease-in-out), visibility 0s linear;flex:none;line-height:20px;overflow:hidden}.ZmdOVa_sectionLabelHidden{opacity:0;visibility:hidden;max-width:0;margin-right:-4px;transition-delay:0s,0s,0s,0s,.18s;transform:translate(-4px)}.ZmdOVa_searchSlot{box-sizing:border-box;min-width:0;max-width:28px;transition:max-width .18s var(--ds-ease-in-out), padding-left .18s var(--ds-ease-in-out);flex:1;align-items:center;margin-left:auto;padding-left:0;display:flex}.ZmdOVa_searchSlotExpanded{max-width:100%;padding-left:0}.ZmdOVa_headerActions{opacity:1;visibility:visible;max-width:60px;transition:max-width .18s var(--ds-ease-in-out), opacity .12s var(--ds-ease-in-out), transform .18s var(--ds-ease-in-out), visibility 0s linear;flex:none;align-items:center;gap:4px;display:flex;overflow:hidden}.ZmdOVa_headerActionsHidden{opacity:0;visibility:hidden;pointer-events:none;max-width:0;transition-delay:0s,0s,0s,.18s;transform:translate(4px)}.ZmdOVa_search{box-sizing:border-box;border-radius:var(--dsw-radius-sm);cursor:text;width:100%;height:28px;color:var(--dsw-alias-label-secondary);transition:width .18s var(--ds-ease-in-out), padding .18s var(--ds-ease-in-out), border-color .18s var(--ds-ease-in-out), background-color .18s var(--ds-ease-in-out);background:0 0;border:none;flex:none;align-items:center;gap:0;margin:0;padding:0;display:flex;overflow:hidden}.ZmdOVa_searchExpanded{border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);width:calc(100% + 4px);height:30px;color:var(--dsw-alias-label-caption);background:0 0;margin-inline:-2px;padding:0 4px 0 0}.ZmdOVa_searchButton{border-radius:var(--dsw-radius-sm);cursor:pointer;width:28px;height:28px;color:inherit;background:0 0;border:none;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}.ZmdOVa_searchExpanded .ZmdOVa_searchButton{width:28px;height:30px}@media (hover:hover){.ZmdOVa_searchButton:hover{background:var(--dsw-alias-interactive-bg-hover)}.ZmdOVa_searchExpanded .ZmdOVa_searchButton:hover{background:0 0}}.ZmdOVa_searchInput{opacity:0;pointer-events:none;width:0;min-width:0;color:var(--dsw-alias-label-primary);transition:opacity .12s var(--ds-ease-in-out);background:0 0;border:none;outline:none;flex:1;font-size:13px;line-height:18px}.ZmdOVa_searchExpanded .ZmdOVa_searchInput{opacity:1;pointer-events:auto;margin-left:-2px}.ZmdOVa_searchInput::placeholder{color:var(--dsw-alias-label-tertiary)}.ZmdOVa_clearButton{border-radius:var(--dsw-radius-sm);cursor:pointer;width:24px;height:24px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}@media (hover:hover){.ZmdOVa_clearButton:hover{background:var(--dsw-alias-interactive-bg-hover)}}.ZmdOVa_rail .ZmdOVa_sectionHeader{justify-content:flex-start;gap:0;margin-bottom:12px;padding-left:0}.ZmdOVa_rail .ZmdOVa_headerActions{max-width:none}.ZmdOVa_rail .ZmdOVa_iconButton{border-radius:var(--dsw-radius-md);width:36px;height:36px;color:var(--dsw-alias-label-primary)}.ZmdOVa_rail .ZmdOVa_search{border-radius:var(--dsw-radius-md);background:0 0;border-color:#0000;gap:0;width:36px;height:36px;margin:0 0 12px;padding:0}.ZmdOVa_rail .ZmdOVa_searchButton{border-radius:var(--dsw-radius-md);width:36px;height:36px;color:var(--dsw-alias-label-primary)}@media (hover:hover){.ZmdOVa_rail .ZmdOVa_searchButton:hover{background:var(--dsw-alias-interactive-bg-hover)}}.ZmdOVa_listArea{min-height:0;margin-left:-4px;margin-right:calc(-1 * var(--dsh-session-list-edge-inset));flex-direction:column;flex:1;padding-left:4px;display:flex;overflow:visible}.ZmdOVa_rail .ZmdOVa_listArea{margin-left:0;margin-right:0;padding-left:0}.ZmdOVa_treeBody{flex-direction:column;flex:1;min-height:0;display:flex;position:relative}.ZmdOVa_fade{left:0;right:var(--dsh-session-list-edge-inset);background:linear-gradient(to bottom, transparent, var(--dsw-specific-sidebar-fill));pointer-events:none;height:24px;position:absolute;bottom:0}[data-platform=darwin] .ZmdOVa_fade{display:none}.ZmdOVa_wide{animation:ZmdOVa_wide-in .2s var(--ds-ease-in-out)}@keyframes ZmdOVa_wide-in{0%{opacity:0}}.ZmdOVa_list{min-height:0;margin-left:-4px;margin-right:var(--dsh-session-list-scrollbar-offset);padding-left:4px;padding-right:calc(var(--dsh-session-list-edge-inset) - var(--dsh-session-list-scrollbar-width) - var(--dsh-session-list-scrollbar-offset));scrollbar-gutter:stable;flex:1;padding-bottom:16px;overflow-y:auto}.ZmdOVa_flatList>*+*,.ZmdOVa_searchTree>[role=treeitem]+[role=treeitem],.ZmdOVa_groupSection>*+*{margin-top:2px}.ZmdOVa_searchStatus{color:var(--dsw-alias-label-tertiary);padding:10px 12px;font-size:12px;line-height:18px}.ZmdOVa_skeletonRow{box-sizing:border-box;align-items:flex-start;gap:8px;min-height:48px;padding:6px 8px 7px;display:flex}.ZmdOVa_skeletonDot{corner-shape:round;border-radius:50%;flex:none;width:16px;height:16px}.ZmdOVa_skeletonBars{flex-direction:column;flex:1;gap:6px;min-width:0;display:flex}.ZmdOVa_skeletonDot,.ZmdOVa_skeletonBar{background:var(--dsw-alias-bg-skeleton);animation:2s cubic-bezier(.36,0,.64,1) infinite ZmdOVa_search-skeleton}.ZmdOVa_skeletonBar{border-radius:var(--dsw-radius-xs);width:65%;height:16px}.ZmdOVa_skeletonBarWide{width:90%;height:13px}@keyframes ZmdOVa_search-skeleton{0%{opacity:1}40%{opacity:.6}80%,to{opacity:1}}.ZmdOVa_groupSection{position:relative}.ZmdOVa_groupSection+.ZmdOVa_groupSection{margin-top:4px}.ZmdOVa_listTopDropIndicator,.ZmdOVa_workspaceDropBefore:before,.ZmdOVa_workspaceDropAfter:after{content:\"\";z-index:1;background:linear-gradient(55deg, transparent calc(50% - 1px), var(--dsw-alias-state-business-primary) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)) 0 0 / 5px 7px no-repeat, linear-gradient(125deg, transparent calc(50% - 1px), var(--dsw-alias-state-business-primary) calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)) 0 5px / 5px 7px no-repeat, linear-gradient(var(--dsw-alias-state-business-primary) 0 0) 4px 5px / calc(100% - 4px) 2px no-repeat;pointer-events:none;height:12px;position:absolute;left:0;right:0}.ZmdOVa_listTopDropIndicator{top:-8px;left:0;right:var(--dsh-session-list-edge-inset)}.ZmdOVa_listTopDropActive>.ZmdOVa_workspaceDropBefore:first-child:before{display:none}.ZmdOVa_workspaceDropBefore:before{top:-8px}.ZmdOVa_workspaceDropAfter:after{bottom:-8px}.ZmdOVa_sessionOverflowButton{border-radius:var(--dsw-radius-sm);width:100%;height:28px;padding:0 12px 0 calc(28px + var(--dsh-workspace-indent,0px));cursor:pointer;text-align:left;color:var(--dsw-alias-label-tertiary);background:0 0;border:none;font-size:12px}.ZmdOVa_groupSection>.ZmdOVa_sessionOverflowButton{margin-top:0}@media (hover:hover){.ZmdOVa_sessionOverflowButton:hover{color:var(--dsw-alias-label-secondary);background:0 0}}.ZmdOVa_empty{color:var(--dsw-alias-label-tertiary);padding:16px 12px;font-size:13px}.ZmdOVa_emptyState{color:var(--dsw-alias-label-tertiary);flex-direction:column;align-items:center;gap:8px;margin-top:80px;padding:0 12px;font-size:13px;line-height:20px;display:flex}.ZmdOVa_emptyState>svg{color:var(--dsw-alias-label-caption);margin-bottom:4px}.ZmdOVa_emptyAction{cursor:pointer;color:var(--dsw-alias-link);background:0 0;border:none;padding:0;font-size:13px;line-height:20px}.ZmdOVa_renameInput{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);width:100%;height:44px;color:var(--dsw-alias-label-primary);background:0 0;outline:none;padding:7px 14px;font-size:14px;font-weight:400;line-height:22px}.ZmdOVa_renameInput:disabled{color:var(--dsw-alias-label-dimmed)}.ZmdOVa_renameError{color:var(--dsw-alias-state-error-primary);margin-top:8px;font-size:12px;line-height:18px}.ZmdOVa_deleteAction:not(:disabled){color:var(--dsw-alias-state-error-primary)}.ZmdOVa_deleteStatus{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}.ZmdOVa_archiveActivity{color:var(--dsw-alias-label-primary);margin:0 0 8px;padding-left:18px;font-size:13px;line-height:20px}.ZmdOVa_archiveActivity li{overflow-wrap:anywhere}@media (prefers-reduced-motion:reduce){.ZmdOVa_wide,.ZmdOVa_skeletonDot,.ZmdOVa_skeletonBar{animation:none}.ZmdOVa_search,.ZmdOVa_sectionLabel,.ZmdOVa_searchSlot,.ZmdOVa_searchInput,.ZmdOVa_headerActions{transition:none}}";
		const tagId$1 = "@deepseek-ai/dsh-client-ui-workspace/WorkspaceBrowser.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$1) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "@deepseek-ai/dsh-client-ui-workspace";
			tag.dataset.pluginCss = tagId$1;
			tag.textContent = css$1;
			document.head.appendChild(tag);
		}
		var WorkspaceBrowser_module_css_default = {
			"archiveActivity": "ZmdOVa_archiveActivity",
			"clearButton": "ZmdOVa_clearButton",
			"deleteAction": "ZmdOVa_deleteAction",
			"deleteStatus": "ZmdOVa_deleteStatus",
			"empty": "ZmdOVa_empty",
			"emptyAction": "ZmdOVa_emptyAction",
			"emptyState": "ZmdOVa_emptyState",
			"fade": "ZmdOVa_fade",
			"flatList": "ZmdOVa_flatList",
			"groupSection": "ZmdOVa_groupSection",
			"headerActions": "ZmdOVa_headerActions",
			"headerActionsHidden": "ZmdOVa_headerActionsHidden",
			"iconButton": "ZmdOVa_iconButton",
			"list": "ZmdOVa_list",
			"listArea": "ZmdOVa_listArea",
			"listTopDropActive": "ZmdOVa_listTopDropActive",
			"listTopDropIndicator": "ZmdOVa_listTopDropIndicator",
			"rail": "ZmdOVa_rail",
			"renameError": "ZmdOVa_renameError",
			"renameInput": "ZmdOVa_renameInput",
			"root": "ZmdOVa_root",
			"search": "ZmdOVa_search",
			"search-skeleton": "ZmdOVa_search-skeleton",
			"searchButton": "ZmdOVa_searchButton",
			"searchExpanded": "ZmdOVa_searchExpanded",
			"searchInput": "ZmdOVa_searchInput",
			"searchSlot": "ZmdOVa_searchSlot",
			"searchSlotExpanded": "ZmdOVa_searchSlotExpanded",
			"searchStatus": "ZmdOVa_searchStatus",
			"searchTree": "ZmdOVa_searchTree",
			"sectionHeader": "ZmdOVa_sectionHeader",
			"sectionLabel": "ZmdOVa_sectionLabel",
			"sectionLabelHidden": "ZmdOVa_sectionLabelHidden",
			"sessionOverflowButton": "ZmdOVa_sessionOverflowButton",
			"skeletonBar": "ZmdOVa_skeletonBar",
			"skeletonBarWide": "ZmdOVa_skeletonBarWide",
			"skeletonBars": "ZmdOVa_skeletonBars",
			"skeletonDot": "ZmdOVa_skeletonDot",
			"skeletonRow": "ZmdOVa_skeletonRow",
			"treeBody": "ZmdOVa_treeBody",
			"viewOptionsMenu": "ZmdOVa_viewOptionsMenu",
			"wide": "ZmdOVa_wide",
			"wide-in": "ZmdOVa_wide-in",
			"workspaceDropAfter": "ZmdOVa_workspaceDropAfter",
			"workspaceDropBefore": "ZmdOVa_workspaceDropBefore"
		};
		//#endregion
		//#region src/client/session-actions/ArchiveSession.tsx
		/**
		* The archive action: a `sidebar.workspaces.session.menu.item` row and a
		* `sidebar.workspaces.session.row.action` button over one injected behavior,
		* plus the `shell.overlay` dialog that confirms stopping a Session's running
		* work before archiving it. The same entries restore an archived row; the
		* notice a successful archive raises and the diagnostics for Host rejections
		* live in the injected callbacks, not here.
		*/
		/**
		* Menu row (order 400): archive, or restore an archived row. Absent while the Session's access
		* snapshot excludes that toggle.
		* @param props - owner share, the archive share, the access Hook, and the menu open state.
		* @returns the row, or nothing when the caller may not toggle this Session's archival.
		*/
		function ArchiveSessionMenuItem({ sessionId, useArchived, useMenuOpenState, useShortcuts, useSessionAccess, archiveSession, unarchiveSession, t }) {
			const [, setMenuOpen] = useMenuOpenState();
			const shortcut = useShortcuts((rows) => rows.find((row) => row.id === "session.archive"));
			const archived = useArchived((set) => set.has(sessionId));
			if (!useSessionAccess(sessionId, archived ? "workspace/unarchiveSession" : "workspace/archiveSession")) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.MenuItemButton, {
				shortcut: archived ? void 0 : shortcut,
				icon: archived ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconUnarchiveOutlineRegular, { size: 14 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconArchiveOutlineRegular, { size: 14 }),
				onSelect: () => {
					setMenuOpen(false);
					(archived ? unarchiveSession : archiveSession)(sessionId);
				},
				children: t(archived ? "menu.unarchiveSession" : "menu.archiveSession")
			});
		}
		/**
		* Hover button (order 100): archive, or restore an archived row. Absent while the Session's access
		* snapshot excludes that toggle.
		* @param props - owner share, the access Hook, and the archive share.
		* @returns the button, or nothing when the caller may not toggle this Session's archival.
		*/
		function ArchiveSessionRowButton({ sessionId, useArchived, useSessionAccess, archiveSession, unarchiveSession, t }) {
			const archived = useArchived((set) => set.has(sessionId));
			if (!useSessionAccess(sessionId, archived ? "workspace/unarchiveSession" : "workspace/archiveSession")) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
				label: t(archived ? "actions.unarchive" : "actions.archive"),
				side: "bottom",
				align: "end",
				delayMs: 500,
				portal: true,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: Rows_module_css_default.iconButton,
					"aria-label": t(archived ? "menu.unarchiveSession" : "menu.archiveSession"),
					onClick: () => {
						(archived ? unarchiveSession : archiveSession)(sessionId);
					},
					children: archived ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconUnarchiveOutlineRegular, { size: 14 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconArchiveOutlineRegular, { size: 14 })
				})
			});
		}
		/**
		* The `shell.overlay` entry: nothing while no confirmation is pending,
		* otherwise one dialog per request (keyed by the Session). Confirming asks
		* the Host to stop the listed work and archive; cancelling leaves the
		* Session running and visible.
		* @param props - the request hook, its settlement, the stop-and-archive hop, and the locale seat.
		* @returns the open dialog, or null.
		*/
		function SessionArchiveConfirmDialog({ useArchiveRequest, settleSessionArchive, stopAndArchiveSession, t }) {
			const request = useArchiveRequest((pending) => pending);
			if (request === null) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ArchiveConfirmForm, {
				request,
				stopAndArchiveSession,
				onSettle: settleSessionArchive,
				t
			}, request.sessionId);
		}
		/** One request's dialog: in-flight and error state die with it. */
		function ArchiveConfirmForm({ request, stopAndArchiveSession, onSettle, t }) {
			const [archiving, setArchiving] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const close = () => {
				if (archiving) return;
				onSettle();
			};
			const confirm = () => {
				setArchiving(true);
				setError(null);
				stopAndArchiveSession(request.sessionId).then(() => {
					setArchiving(false);
					onSettle();
				}).catch((reason) => {
					setArchiving(false);
					setError(reason instanceof Error ? reason.message : String(reason));
				});
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				onClose: close,
				closeLabel: t("close"),
				title: t("archive.confirm.title"),
				description: t("archive.confirm.desc", { title: request.displayTitle }),
				footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					disabled: archiving,
					onClick: close,
					children: t("cancel")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					className: WorkspaceBrowser_module_css_default.deleteAction,
					disabled: archiving,
					onClick: confirm,
					children: t("archive.confirm.action")
				})] }),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
						className: WorkspaceBrowser_module_css_default.archiveActivity,
						"aria-label": t("archive.confirm.activity"),
						children: request.activity.map((entry, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: activityLine(entry, t) }, `${entry.kind}-${String(index)}`))
					}),
					archiving && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: WorkspaceBrowser_module_css_default.deleteStatus,
						role: "status",
						children: t("archive.confirm.pending")
					}),
					error !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: WorkspaceBrowser_module_css_default.renameError,
						role: "alert",
						children: error
					})
				]
			});
		}
		/**
		* One family's line: its count and the items' labels (ids when a family
		* carries no label). A family this dictionary does not know — a provider
		* merged into the kind map — falls through to the generic line.
		*/
		function activityLine(entry, t) {
			const items = entry.items ?? [];
			const n = items.length;
			const names = items.map((item) => item.label ?? item.id).join(t("archive.confirm.listSeparator"));
			const plural = n === 1 ? "one" : "other";
			switch (entry.kind) {
				case "turn": return t("archive.confirm.turn");
				case "subagent": return t(`archive.confirm.subagents.${plural}`, {
					n,
					names
				});
				case "job": return t(`archive.confirm.jobs.${plural}`, {
					n,
					names
				});
				case "schedule": return t(`archive.confirm.schedules.${plural}`, {
					n,
					names
				});
				default: return t(`archive.confirm.other.${plural}`, {
					kind: entry.kind,
					n
				});
			}
		}
		//#endregion
		//#region src/client/session-actions/derived.ts
		/**
		* Project one observable into another, recomputing only when the source
		* snapshot changes identity, so consumers that select from the projection
		* (a Set lookup per row) never rebuild it per read.
		* @param source - the observable to project.
		* @param project - pure projection of one source snapshot.
		* @returns the projected observable, subscribing through the source.
		*/
		function derive(source, project) {
			let seen;
			let value;
			return {
				getSnapshot: () => {
					const snapshot = source.getSnapshot();
					if (value === void 0 || snapshot !== seen) {
						seen = snapshot;
						value = project(snapshot);
					}
					return value;
				},
				subscribe: (listener) => source.subscribe(listener)
			};
		}
		//#endregion
		//#region src/client/session-actions/ForkSession.tsx
		/** The fork action: one `sidebar.workspaces.session.menu.item` row. */
		/**
		* Menu row (order 300): fork at the Session's last completed turn; the child
		* arrives through the Host list beside its source. Absent when the access
		* snapshot excludes `session/fork` for this Session.
		* @param props - owner share, menu open state, access Hook, and the fork share.
		* @returns the row, or nothing when the caller may not fork this Session.
		*/
		function ForkSessionMenuItem({ sessionId, useMenuOpenState, useShortcuts, useSessionAccess, forkSession, t }) {
			const [, setMenuOpen] = useMenuOpenState();
			const shortcut = useShortcuts((rows) => rows.find((row) => row.id === "session.fork"));
			if (!useSessionAccess(sessionId, "session/fork")) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.MenuItemButton, {
				shortcut,
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconBranchOutlineRegular, {}),
				onSelect: () => {
					setMenuOpen(false);
					forkSession(sessionId);
				},
				children: t("menu.fork")
			});
		}
		//#endregion
		//#region src/client/session-actions/PinSession.tsx
		/**
		* The pin action: a `sidebar.workspaces.session.menu.item` row and a
		* `sidebar.workspaces.session.row.action` button over one injected behavior.
		* Pin and archive are mutually exclusive on the Host, so the action reads both
		* sets and does not offer itself on an archived row; what a pin does beyond
		* the Host call (fronting the Session in its saved orders, the failure
		* notice) lives in the injected callbacks, not here.
		*/
		/** The row's pin and archive membership, one Set lookup each, and whether its access allows the toggle. */
		function usePinState({ sessionId, usePinned, useArchived, useSessionAccess }) {
			const pinned = usePinned((set) => set.has(sessionId));
			return {
				pinned,
				archived: useArchived((archived) => archived.has(sessionId)),
				allowed: useSessionAccess(sessionId, pinned ? "workspace/unpinSession" : "workspace/pinSession")
			};
		}
		/**
		* Menu row (order 100): pin or unpin by the row's current state; absent on archived rows and while
		* the Session's access snapshot excludes that toggle.
		* @param props - owner share, the pin share, the access Hook, and the menu open state.
		* @returns the row, or null for an archived or refused Session.
		*/
		function PinSessionMenuItem(props) {
			const { sessionId, useMenuOpenState, pinSession, unpinSession, t } = props;
			const [, setMenuOpen] = useMenuOpenState();
			const { pinned, archived, allowed } = usePinState(props);
			if (archived || !allowed) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.MenuItemButton, {
				icon: pinned ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPinFillRegular, {}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPinOutlineRegular, {}),
				onSelect: () => {
					setMenuOpen(false);
					(pinned ? unpinSession : pinSession)(sessionId);
				},
				children: t(pinned ? "menu.unpinSession" : "menu.pinSession")
			});
		}
		/**
		* Hover button (order 200, rightmost: it lands where the rest-state pin marker sits); absent on
		* archived rows and while the Session's access snapshot excludes that toggle.
		* @param props - owner share, the access Hook, and the pin share.
		* @returns the button, or null for an archived or refused Session.
		*/
		function PinSessionRowButton(props) {
			const { sessionId, pinSession, unpinSession, t } = props;
			const { pinned, archived, allowed } = usePinState(props);
			if (archived || !allowed) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
				label: t(pinned ? "actions.unpin" : "actions.pin"),
				side: "bottom",
				align: "end",
				delayMs: 500,
				portal: true,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: Rows_module_css_default.iconButton,
					"aria-label": t(pinned ? "menu.unpinSession" : "menu.pinSession"),
					onClick: () => {
						(pinned ? unpinSession : pinSession)(sessionId);
					},
					children: pinned ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPinFillRegular, { size: 14 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPinOutlineRegular, { size: 14 })
				})
			});
		}
		//#endregion
		//#region src/client/session-actions/RenameSession.tsx
		/**
		* The rename action: a `sidebar.workspaces.session.menu.item` row that raises
		* the rename request, and the `shell.overlay` dialog entry that answers it.
		* The dialog lives outside the row menu because the row unmounts with the
		* menu; the browser raises the same request from a title double-click.
		*/
		/**
		* Menu row (order 200): ask for the rename dialog, seeded with the row's current title. Absent while
		* the Session's access snapshot excludes `session/rename`.
		* @param props - owner share, menu open state, access Hook, and the rename share.
		* @returns the row, or nothing when the caller may not rename this Session.
		*/
		function RenameSessionMenuItem({ sessionId, displayTitle, useMenuOpenState, useShortcuts, useSessionAccess, requestSessionRename, t }) {
			const [, setMenuOpen] = useMenuOpenState();
			const shortcut = useShortcuts((rows) => rows.find((row) => row.id === "session.rename"));
			if (!useSessionAccess(sessionId, "session/rename")) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.MenuItemButton, {
				shortcut,
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconEditOutlineRegular, {}),
				onSelect: () => {
					setMenuOpen(false);
					requestSessionRename(sessionId, displayTitle);
				},
				children: t("rename")
			});
		}
		/**
		* The `shell.overlay` entry: nothing while no rename is requested, otherwise
		* one dialog per request (keyed by the Session, so a new request starts a
		* fresh draft). Sessions have no client-side name-conflict rule (the host
		* normalizes), and unlike Workspace rename an unchanged title is NOT
		* blocked. An unnamed Session starts with an empty draft and requires a name.
		* @param props - the request hook, its settlement, the rename hop, and the locale seat.
		* @returns the open dialog, or null.
		*/
		function SessionRenameDialog({ useRenameRequest, settleSessionRename, renameSession, t }) {
			const request = useRenameRequest((pending) => pending);
			if (request === null) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RenameForm, {
				request,
				renameSession,
				onSettle: settleSessionRename,
				t
			}, request.sessionId);
		}
		/** One request's dialog: the draft seeds from the request on mount; in-flight and error state die with it. */
		function RenameForm({ request, renameSession, onSettle, t }) {
			const [draft, setDraft] = (0, react.useState)(request.currentTitle);
			const [renaming, setRenaming] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const composingRef = (0, react.useRef)(false);
			const trimmed = draft.trim();
			const blocked = renaming || trimmed === "";
			const close = () => {
				if (renaming) return;
				onSettle();
			};
			const confirm = () => {
				if (blocked) return;
				setRenaming(true);
				setError(null);
				renameSession(request.sessionId, trimmed).then(() => {
					setRenaming(false);
					onSettle();
				}).catch((reason) => {
					setRenaming(false);
					setError(reason instanceof Error ? reason.message : String(reason));
				});
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				onClose: close,
				closeLabel: t("close"),
				title: t("rename.session.title"),
				footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					disabled: renaming,
					onClick: close,
					children: t("cancel")
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					disabled: blocked,
					onClick: confirm,
					children: t("rename")
				})] }),
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
					className: WorkspaceBrowser_module_css_default.renameInput,
					value: draft,
					"aria-label": t("field.sessionName"),
					"data-modal-autofocus": true,
					disabled: renaming,
					onFocus: (e) => {
						e.target.select();
					},
					onChange: (e) => {
						setDraft(e.target.value);
						setError(null);
					},
					onCompositionStart: () => {
						composingRef.current = true;
					},
					onCompositionEnd: () => {
						composingRef.current = false;
					},
					onKeyDown: (e) => {
						if (e.key === "Enter" && !composingRef.current) {
							e.preventDefault();
							confirm();
						}
					}
				}), error !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: WorkspaceBrowser_module_css_default.renameError,
					role: "alert",
					children: error
				})]
			});
		}
		//#endregion
		//#region src/client/session-actions/RowActionToast.tsx
		/**
		* Dispatch the current notice without interpreting its business payload.
		* @param props - Current notice, dismissal, and the declared keyed renderer.
		* @returns The selected notice presentation, or nothing.
		*/
		function RowActionToast({ useToast, dismissToast, renderSlot }) {
			const notice = useToast((current) => current);
			if (notice === null) return null;
			return renderSlot("workspace.toast", {
				...notice,
				dismissToast
			}, { entryKey: notice.kind });
		}
		//#endregion
		//#region src/client/toast/Toast.tsx
		/** One presentation Factory and the adapters for keyed Workspace notices. */
		/**
		* Render one notice using the shared Factory.
		* @param props - Keyed payload, injected display mapping, locale, and Factory renderer.
		* @returns The shared Toast occurrence.
		*/
		function ToastEntry(props) {
			const { dismissToast, display, t, renderFactorySlot, seq } = props;
			return renderFactorySlot("workspace.toast.content", {
				...display(props, t, dismissToast),
				seq,
				onDone: dismissToast
			});
		}
		/**
		* Keep the archive filter action reactive without subscribing unrelated notices.
		* @param props - Archive notice, display mapping, and the existing viewing store.
		* @returns The shared Toast occurrence with its current actions.
		*/
		function ArchiveToastEntry(props) {
			const { dismissToast, display, filterAction, useStore, t, renderFactorySlot, seq } = props;
			const archivedVisible = useStore((state) => (state.archivedFilter ?? "default") !== "default");
			const fields = display(props, t, dismissToast);
			return renderFactorySlot("workspace.toast.content", {
				...fields,
				actions: [...fields.actions ?? [], ...archivedVisible ? [] : [filterAction(t, dismissToast)]],
				seq,
				onDone: dismissToast
			});
		}
		/**
		* Present plain display data with the shared primitive's timing and portal.
		* @param props - Localized display fields, display identity, and dismissal.
		* @returns One Toast, remounted only for a new display identity.
		*/
		function WorkspaceToast({ seq, text, tone, holdMs, actions, onDone }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Toast, {
				text,
				onDone,
				...tone === "success" ? { tone: "success" } : {},
				...tone === "warning" ? { icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningOutlineRegular, {}) } : {},
				...holdMs === void 0 ? {} : { holdMs },
				...actions === void 0 ? {} : { actions }
			}, seq);
		}
		//#endregion
		//#region src/client/toast/register.ts
		/** Register notice presentations with their business-owned display fields and actions.
		* @param ctx - Workspace plugin context.
		* @param viewStore - Viewing store, read only by archive notices.
		* @param actions - Archive and source-opening callbacks.
		*/
		function registerToasts(ctx, viewStore, actions) {
			const archiveFilterAction = (t, dismiss) => ({
				prefix: t("toast.archivedOr"),
				label: t("toast.archivedFilter"),
				onClick: () => {
					dismiss();
					actions.showArchived();
				}
			});
			ctx.slots.registerFactory({
				name: "workspace.toast.content",
				scope: "root"
			}, WorkspaceToast);
			ctx.slots.inject("workspace.toast", function* () {
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "sessionIdCopied",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.sessionIdCopied"),
						tone: "success"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "sessionIdCopyFailed",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.sessionIdCopyFailed"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "pinFailed",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.pinFailed"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "unpinFailed",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.unpinFailed"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "archivedNotOpenable",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("toast.archivedNotOpenable"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "defaultWorkspaceFailed",
					locale: "workspace",
					inject: () => ({ display: (_notice, t) => ({
						text: t("defaultWorkspace.failed"),
						tone: "warning"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "shortcutForkFailed",
					locale: "workspace",
					inject: () => ({ display: (notice, t) => ({
						text: t(notice.reason === "unavailable" ? "shortcut.noCompletedTurn" : "shortcut.forkFailed"),
						tone: "plain"
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "createFailed",
					locale: "workspace",
					inject: () => ({ display: (notice, t) => ({
						text: t("toast.createFailed", { message: notice.message }),
						tone: "warning",
						holdMs: 6e3
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "forkRequiresOpen",
					locale: "workspace",
					inject: () => ({ display: (notice, t, dismiss) => ({
						text: t("toast.forkRequiresOpen"),
						tone: "warning",
						holdMs: 6e3,
						actions: [{
							label: t("toast.openForkSource"),
							onClick: () => {
								dismiss();
								actions.openForkSource(notice.sessionId);
							}
						}]
					}) })
				}, ToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "archived",
					locale: "workspace",
					store: viewStore,
					inject: () => ({
						display: (notice, t, dismiss) => ({
							text: t("toast.archived"),
							tone: "success",
							holdMs: 6e3,
							actions: [{
								label: t("toast.archivedUndo"),
								onClick: () => {
									dismiss();
									actions.undoArchive(notice.sessionId);
								}
							}]
						}),
						filterAction: archiveFilterAction
					})
				}, ArchiveToastEntry);
				yield ctx.slots.register({
					name: "workspace.toast",
					key: "stoppedAndArchived",
					locale: "workspace",
					store: viewStore,
					inject: () => ({
						display: (notice, t, dismiss) => ({
							text: t("toast.stoppedAndArchived"),
							tone: "success",
							holdMs: 6e3,
							actions: [{
								label: t("toast.archivedUndo"),
								onClick: () => {
									dismiss();
									actions.undoArchive(notice.sessionId);
								}
							}]
						}),
						filterAction: archiveFilterAction
					})
				}, ArchiveToastEntry);
			});
		}
		//#endregion
		//#region src/client/session-actions/SessionId.tsx
		/** Copy the row's Session ID without opening its history. */
		/**
		* Copy the complete ID after dismissing the row menu.
		* @param props - Row identity, menu dismissal, clipboard action, and locale.
		* @returns The final built-in menu item.
		*/
		function SessionIdMenuItem({ sessionId, useMenuOpenState, copySessionId, t }) {
			const [, setMenuOpen] = useMenuOpenState();
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.MenuItemButton, {
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCopyOutlineRegular, {}),
				onSelect: () => {
					setMenuOpen(false);
					copySessionId(sessionId);
				},
				children: t("menu.sessionId")
			});
		}
		/**
		* The text one Workspace is labeled with. A Workspace still carrying the
		* automatic first-use title reads as the caller's localized default name; every
		* other title reads verbatim in every language. A title the user typed as
		* exactly {@link DEFAULT_WORKSPACE_DIRECTORY} is labeled as the default too;
		* nothing else depends on the distinction.
		* @param title - stored Workspace title.
		* @param localizedDefault - the default Workspace name in the active language.
		* @returns the title to display.
		*/
		function workspaceDisplayTitle(title, localizedDefault) {
			return title === "default-workspace" ? localizedDefault : title;
		}
		//#endregion
		//#region src/client/path-suffix.ts
		/** Path suffixes that tell same-titled Workspaces apart. */
		/**
		* Map each Workspace whose display title another listed Workspace shares to
		* the shortest run of trailing path segments that no other same-titled
		* Workspace's path ends with, keeping the path's own separators. Workspaces
		* with a unique title get no entry.
		* @param workspaces - id, display title, and canonical path of each listed Workspace.
		* @returns distinguishing suffix by Workspace id.
		*/
		function distinguishingPathSuffixes(workspaces) {
			const rows = workspaces.map((workspace) => ({
				...workspace,
				parts: workspace.path.split(/([\\/])/)
			}));
			const suffix = (parts, count) => parts.slice(-(2 * count - 1)).join("");
			const suffixes = /* @__PURE__ */ new Map();
			for (const row of rows) {
				const peers = rows.filter((other) => other !== row && other.title === row.title);
				if (peers.length === 0) continue;
				let count = 1;
				while (2 * count - 1 < row.parts.length && (suffix(row.parts, count) === "" || peers.some((peer) => suffix(peer.parts, count) === suffix(row.parts, count)))) count++;
				suffixes.set(row.id, suffix(row.parts, count));
			}
			return suffixes;
		}
		//#endregion
		//#region \0dsh-css:/home/radxa/刻鱼鱼/deepseek-harness-master/packages/client/ui-workspace/src/client/WorkspacePicker.module.css.mjs
		const css = ".iifVJG_modalAction{min-width:72px}.iifVJG_modalError,.iifVJG_menuStatus{margin-top:8px;font-size:12px;line-height:18px}.iifVJG_modalError{color:var(--dsw-alias-state-error-primary)}.iifVJG_menuStatus,.iifVJG_pathSuffix{color:var(--dsw-alias-label-secondary)}.iifVJG_disambiguated{gap:4px;min-width:0;display:flex}.iifVJG_title,.iifVJG_pathSuffix{text-overflow:ellipsis;min-width:0;overflow:hidden}.iifVJG_pathSuffix{flex:none;max-width:75%}";
		const tagId = "@deepseek-ai/dsh-client-ui-workspace/WorkspacePicker.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "@deepseek-ai/dsh-client-ui-workspace";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		var WorkspacePicker_module_css_default = {
			"disambiguated": "iifVJG_disambiguated",
			"menuStatus": "iifVJG_menuStatus",
			"modalAction": "iifVJG_modalAction",
			"modalError": "iifVJG_modalError",
			"pathSuffix": "iifVJG_pathSuffix",
			"title": "iifVJG_title"
		};
		//#endregion
		//#region src/client/WorkspacePicker.tsx
		const ADD_WORKSPACE = "::add-workspace";
		/**
		* Render the pick menu plus the adoption error dialog.
		* @param props - owner-controlled flow props.
		* @returns menu + dialog elements.
		*/
		function WorkspacePickFlow({ t, open, anchorRef, useWorkspaces, createWorkspace, useDirectoryFlow, renderDirectoryFlow, onPick, onClose, addOnly = false, onBusyChange, side = "bottom", selectedId }) {
			const workspaceSnapshot = useWorkspaces((state) => state);
			const workspaces = workspaceSnapshot.items;
			const getAnchorRect = (0, react.useCallback)(() => anchorRef?.current?.getBoundingClientRect() ?? null, [anchorRef]);
			const [errorOpen, setErrorOpen] = (0, react.useState)(false);
			const [modalError, setModalError] = (0, react.useState)(null);
			const [flowOpen, setFlowOpen] = (0, react.useState)(false);
			const [pickingFolder, setPickingFolder] = (0, react.useState)(false);
			const flowBusy = flowOpen || pickingFolder;
			(0, react.useEffect)(() => {
				onBusyChange?.(flowBusy);
			}, [flowBusy, onBusyChange]);
			const flowAvailable = useDirectoryFlow((occupied) => occupied);
			(0, react.useEffect)(() => {
				if (flowOpen && !flowAvailable) setFlowOpen(false);
			}, [flowOpen, flowAvailable]);
			const addEntries = flowAvailable ? [{
				id: ADD_WORKSPACE,
				label: t("menu.addWorkspace"),
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlusOutlineRegular, { size: 16 }),
				disabled: flowBusy
			}] : [];
			const pinAdd = !addOnly && workspaces.length > 0;
			const defaultWorkspaceName = t("workspace.defaultName");
			const listed = (0, react.useMemo)(() => {
				if (!pinAdd) return [];
				const rows = workspaces.map((workspace) => ({
					id: workspace.workspaceId,
					title: workspaceDisplayTitle(workspace.title, defaultWorkspaceName),
					path: workspace.path
				}));
				const suffixes = distinguishingPathSuffixes(rows);
				return rows.map((row) => ({
					...row,
					suffix: suffixes.get(row.id)
				}));
			}, [
				pinAdd,
				workspaces,
				defaultWorkspaceName
			]);
			const items = pinAdd ? listed.map(({ id, title, path, suffix }) => ({
				id,
				label: suffix === void 0 ? title : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					className: WorkspacePicker_module_css_default.disambiguated,
					title: path,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: WorkspacePicker_module_css_default.title,
							children: title
						}),
						" ",
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: WorkspacePicker_module_css_default.pathSuffix,
							children: suffix
						})
					]
				}),
				icon: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconFolderCloseRegular, { size: 16 }),
				disabled: flowBusy
			})) : addEntries;
			const menuIsEmpty = items.length === 0;
			const closeModal = () => {
				setErrorOpen(false);
				setModalError(null);
			};
			/** Adopt a picked directory; failures land in the folder-error dialog (Choose again reopens the flow). */
			const adoptDirectory = (path) => createWorkspace({ path }).then((workspace) => {
				setFlowOpen(false);
				onPick(workspace.workspaceId);
			}).catch((reason) => {
				setModalError(reason instanceof Error ? reason.message : String(reason));
				setFlowOpen(false);
				setErrorOpen(true);
			});
			const openDirectoryFlow = (0, react.useCallback)(() => {
				onClose();
				setErrorOpen(false);
				setModalError(null);
				setFlowOpen(true);
			}, [onClose]);
			const listSettled = addOnly || workspaceSnapshot.phase === "ready";
			const addIsTheOnlyEntry = !pinAdd && listSettled && addEntries.length === 1;
			(0, react.useEffect)(() => {
				if (open && addIsTheOnlyEntry && !flowBusy) openDirectoryFlow();
			}, [
				open,
				addIsTheOnlyEntry,
				flowBusy,
				openDirectoryFlow
			]);
			/** Owner side of the flow conversation: adopt keeps the flow open (busy) until the Host answers. */
			const flowOwner = {
				open: flowOpen,
				busy: pickingFolder,
				onPicked: (path) => {
					setPickingFolder(true);
					adoptDirectory(path).finally(() => {
						setPickingFolder(false);
					});
				},
				onCancel: () => {
					setFlowOpen(false);
				},
				onError: (message) => {
					setFlowOpen(false);
					setModalError(message);
					setErrorOpen(true);
				}
			};
			const handleSelect = (id) => {
				if (id === ADD_WORKSPACE) {
					openDirectoryFlow();
					return;
				}
				onPick(id);
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
					open: open && !addIsTheOnlyEntry && !menuIsEmpty,
					anchor: null,
					items,
					...pinAdd ? { footer: addEntries } : {},
					selectedId,
					onSelect: handleSelect,
					onClose,
					side,
					portal: true,
					getAnchorRect
				}),
				open && !addIsTheOnlyEntry && !menuIsEmpty && workspaceSnapshot.phase === "pending" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: WorkspacePicker_module_css_default.menuStatus,
					role: "status",
					children: t("picker.loading")
				}),
				renderDirectoryFlow(flowOwner),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
					open: errorOpen,
					onClose: closeModal,
					closeLabel: t("close"),
					title: t("folderError.title"),
					footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "outline",
						className: WorkspacePicker_module_css_default.modalAction,
						onClick: closeModal,
						children: t("cancel")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "primary",
						className: WorkspacePicker_module_css_default.modalAction,
						disabled: !flowAvailable,
						onClick: openDirectoryFlow,
						children: t("folderError.retry")
					})] }),
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: WorkspacePicker_module_css_default.modalError,
						role: "alert",
						children: modalError
					})
				})
			] });
		}
		/**
		* The conversation empty-state registration: adapts the owner share to the
		* core flow (all state and semantics live in the flow / the owner).
		* @param props - empty-state slot props (owner share + injected creation callback).
		* @returns the flow element.
		*/
		function WorkspacePicker({ open, anchorRef, useWorkspaces, selectedId, onPick, onClose, createWorkspace, useDirectoryFlow, renderSlot, t }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkspacePickFlow, {
				t,
				open,
				anchorRef,
				useWorkspaces,
				createWorkspace,
				useDirectoryFlow,
				renderDirectoryFlow: (owner) => renderSlot("conversation.hero.workspace.directoryFlow", owner),
				selectedId,
				onPick,
				onClose
			});
		}
		//#endregion
		//#region src/client/locales.ts
		/**
		* `workspace` namespace dictionaries: the browsing region (section header,
		* search, tree rows, dialogs) and the pick/add flow. Runtime failure
		* messages (wire error strings) pass through untranslated by policy.
		*/
		/** Simplified Chinese dictionary (the key-set source of truth). */
		const zh = {
			"defaultWorkspace.failed": "无法创建默认工作区，请通过“选择工作区”选择文件夹",
			"draft.workspaceRequired": "请先选择工作区",
			"draft.initializationFailed": "暂时无法填入草稿，请稍后重试",
			"group.ungrouped": "未分组",
			"session.new": "新会话",
			"session.untitled": "未命名",
			"shortcut.noSession": "请先选择一个会话",
			"shortcut.noPicker": "目录选择器不可用",
			"shortcut.directoryBusy": "正在选择或添加工作区",
			"shortcut.noCompletedTurn": "当前会话没有已结束的轮次",
			"shortcut.forkFailed": "无法分叉会话，请重试",
			"section.workspaces": "工作区",
			"section.sessions": "会话",
			"viewOptions.label": "视图选项",
			"groupBy.label": "分组方式",
			"groupBy.workspace": "按工作区",
			"groupBy.workspaceTree": "按工作区树",
			"groupBy.flat": "单列表",
			"orderBy.label": "排序方式",
			"orderBy.manual": "手动排序",
			"orderBy.updated": "最近更新",
			"filterBy.label": "筛选会话",
			"viewOptions.hideArchived": "隐藏已归档",
			"viewOptions.showArchived": "全部对话（显示已归档）",
			"viewOptions.onlyArchived": "仅显示已归档",
			"sessions.expand": "展开其余 {n} 个会话",
			"sessions.collapse": "收起",
			"empty.none": "暂无会话",
			"empty.noneArchived": "暂无已归档会话",
			"empty.viewOthers": "查看其他会话",
			"empty.noMatches": "无匹配结果",
			"workspace.add": "添加工作区",
			"search.sessions.aria": "搜索会话",
			"search.placeholder": "搜索会话名称",
			"search.clear": "清除搜索",
			"search.results.aria": "搜索结果",
			"search.pending": "正在搜索会话历史…",
			"search.noMatches": "无匹配会话",
			"search.hasMore": "仅显示前 {n} 条结果，请缩小搜索范围。",
			"menu.addWorkspace": "添加工作区…",
			"picker.loading": "正在加载工作区…",
			"conflict.named": "已存在名为“{name}”的工作区。",
			"folderError.title": "无法打开文件夹",
			"folderError.retry": "重新选择",
			"rename": "重命名",
			"rename.workspace.title": "重命名工作区",
			"rename.session.title": "重命名会话",
			"field.workspaceName": "工作区名称",
			"field.sessionName": "会话名称",
			"delete.workspace": "删除工作区",
			"delete.desc": "将把“{name}”从工作区列表中移除。文件夹与会话记录会保留，其会话将显示在“未分组”下。",
			"delete.pending": "正在删除工作区…",
			"menu.fork": "分叉会话",
			"menu.archiveSession": "归档会话",
			"menu.unarchiveSession": "取消归档",
			"menu.pinSession": "置顶会话",
			"menu.unpinSession": "取消置顶",
			"menu.sessionId": "复制 Session ID",
			"toast.sessionIdCopied": "Session ID 已复制",
			"toast.sessionIdCopyFailed": "复制失败，请重试",
			"row.archived": "已归档",
			"row.pinned": "已置顶",
			"toast.archivedNotOpenable": "已归档对话暂时无法查看，请取消归档后查看",
			"toast.archived": "会话已归档，可",
			"toast.stoppedAndArchived": "已停止并归档，可",
			"archive.confirm.title": "停止并归档此会话？",
			"archive.confirm.desc": "“{title}”仍有正在进行的工作。归档会先停止这些工作；之后可在侧栏筛选“全部对话（显示已归档）”中恢复会话，被停止的工作不会自动继续。",
			"archive.confirm.activity": "将被停止的工作",
			"archive.confirm.turn": "进行中的回合",
			"archive.confirm.subagents.one": "{n} 个运行中的子智能体：{names}",
			"archive.confirm.subagents.other": "{n} 个运行中的子智能体：{names}",
			"archive.confirm.jobs.one": "{n} 个后台任务：{names}",
			"archive.confirm.jobs.other": "{n} 个后台任务：{names}",
			"archive.confirm.schedules.one": "{n} 条定时提醒：{names}",
			"archive.confirm.schedules.other": "{n} 条定时提醒：{names}",
			"archive.confirm.other.one": "{n} 项其他工作（{kind}）",
			"archive.confirm.other.other": "{n} 项其他工作（{kind}）",
			"archive.confirm.listSeparator": "、",
			"archive.confirm.action": "停止并归档",
			"archive.confirm.pending": "正在停止并归档…",
			"toast.archivedUndo": "撤销",
			"toast.archivedOr": "或",
			"toast.archivedFilter": "筛选已归档会话",
			"toast.pinFailed": "置顶失败，请稍后重试",
			"toast.unpinFailed": "取消置顶失败，请稍后重试",
			"toast.createFailed": "新建会话失败：{message}",
			"toast.forkRequiresOpen": "请先打开原会话完成迁移，再创建分支",
			"toast.openForkSource": "打开原会话",
			"sessions.count.one": "{n} 个会话",
			"sessions.count.other": "{n} 个会话",
			"actions.workspace.aria": "工作区“{name}”的操作",
			"actions.session.aria": "会话“{name}”的操作",
			"actions.archive": "归档会话",
			"actions.unarchive": "取消归档",
			"actions.pin": "置顶会话",
			"actions.unpin": "取消置顶",
			"actions.newSession": "新会话",
			"actions.newSession.aria": "在“{name}”中新建会话",
			"status.running": "进行中",
			"status.subagentsRunning.one": "{n} 个子智能体运行中",
			"status.subagentsRunning.other": "{n} 个子智能体运行中",
			"status.idle": "空闲",
			"status.waitingApproval": "等待审批",
			"status.planReview": "计划待审",
			"status.waitingAnswer": "等待回答",
			"status.compact.approval": "待审批",
			"status.compact.planReview": "计划待审",
			"status.compact.answer": "待回答",
			"status.completed": "已完成",
			"hover.created": "创建于 {time}",
			"hover.copied": "已复制",
			"date.ymd": "{y}年{m}月{d}日",
			"time.now": "刚刚",
			"time.minutes": "{n}分钟",
			"time.hours": "{n}小时",
			"time.days": "{n}天",
			"time.months": "{n}个月",
			"time.years": "{n}年",
			"time.ago": "{t}前"
		};
		/** English dictionary, checked complete against the zh key set. */
		const en = {
			"defaultWorkspace.failed": "Unable to create default workspace. Use Choose workspace to select a folder.",
			"draft.workspaceRequired": "Choose a workspace first.",
			"draft.initializationFailed": "Could not fill the draft. Please try again shortly.",
			"group.ungrouped": "Ungrouped",
			"session.new": "New Session",
			"session.untitled": "Untitled",
			"shortcut.noSession": "Select a session first",
			"shortcut.noPicker": "Directory picker unavailable",
			"shortcut.directoryBusy": "Selecting or adding a workspace",
			"shortcut.noCompletedTurn": "This session has no completed turn",
			"shortcut.forkFailed": "Could not fork the session. Try again.",
			"section.workspaces": "Workspaces",
			"section.sessions": "Sessions",
			"viewOptions.label": "View options",
			"groupBy.label": "Group by",
			"groupBy.workspace": "WorkSpace",
			"groupBy.workspaceTree": "Workspace Tree",
			"groupBy.flat": "In one list",
			"orderBy.label": "Order by",
			"orderBy.manual": "Manual",
			"orderBy.updated": "Last updated",
			"filterBy.label": "Filter sessions",
			"viewOptions.hideArchived": "Hide archived",
			"viewOptions.showArchived": "All conversations (show archived)",
			"viewOptions.onlyArchived": "Archived only",
			"sessions.expand": "Show {n} more sessions",
			"sessions.collapse": "Show less",
			"empty.none": "No sessions yet",
			"empty.noneArchived": "No archived sessions yet",
			"empty.viewOthers": "View other sessions",
			"empty.noMatches": "No matches",
			"workspace.add": "Add workspace",
			"search.sessions.aria": "Search sessions",
			"search.placeholder": "Search session names",
			"search.clear": "Clear search",
			"search.results.aria": "Search results",
			"search.pending": "Searching session history…",
			"search.noMatches": "No matching sessions",
			"search.hasMore": "Showing the first {n} results. Narrow your search.",
			"menu.addWorkspace": "Add workspace…",
			"picker.loading": "Loading workspaces…",
			"conflict.named": "A workspace named “{name}” already exists.",
			"folderError.title": "Couldn’t open folder",
			"folderError.retry": "Choose again",
			"rename": "Rename",
			"rename.workspace.title": "Rename workspace",
			"rename.session.title": "Rename session",
			"field.workspaceName": "Workspace name",
			"field.sessionName": "Session name",
			"delete.workspace": "Delete workspace",
			"delete.desc": "This removes “{name}” from the workspace list. The folder and session logs will be kept. Its sessions will appear under Ungrouped.",
			"delete.pending": "Deleting workspace…",
			"menu.fork": "Fork session",
			"menu.archiveSession": "Archive session",
			"menu.unarchiveSession": "Unarchive session",
			"menu.pinSession": "Pin session",
			"menu.unpinSession": "Unpin session",
			"menu.sessionId": "Copy Session ID",
			"toast.sessionIdCopied": "Session ID copied",
			"toast.sessionIdCopyFailed": "Copy failed. Try again.",
			"row.archived": "Archived",
			"row.pinned": "Pinned",
			"toast.archivedNotOpenable": "Archived sessions cannot be opened. Unarchive it to view.",
			"toast.archived": "Session archived. You can ",
			"toast.stoppedAndArchived": "Session stopped and archived. You can ",
			"archive.confirm.title": "Stop and archive this session?",
			"archive.confirm.desc": "“{title}” still has work in progress. Archiving stops it first; you can restore the session later from the “All conversations (show archived)” filter in the sidebar, and the stopped work will not resume on its own.",
			"archive.confirm.activity": "Work that will be stopped",
			"archive.confirm.turn": "The turn in progress",
			"archive.confirm.subagents.one": "{n} running subagent: {names}",
			"archive.confirm.subagents.other": "{n} running subagents: {names}",
			"archive.confirm.jobs.one": "{n} background job: {names}",
			"archive.confirm.jobs.other": "{n} background jobs: {names}",
			"archive.confirm.schedules.one": "{n} scheduled reminder: {names}",
			"archive.confirm.schedules.other": "{n} scheduled reminders: {names}",
			"archive.confirm.other.one": "{n} other item of work ({kind})",
			"archive.confirm.other.other": "{n} other items of work ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Stop and archive",
			"archive.confirm.pending": "Stopping and archiving…",
			"toast.archivedUndo": "undo",
			"toast.archivedOr": " or ",
			"toast.archivedFilter": "filter archived sessions",
			"toast.pinFailed": "Pin failed. Try again later.",
			"toast.unpinFailed": "Unpin failed. Try again later.",
			"toast.createFailed": "New session failed: {message}",
			"toast.forkRequiresOpen": "Open the original session to complete migration before creating a branch.",
			"toast.openForkSource": "Open original session",
			"sessions.count.one": "{n} session",
			"sessions.count.other": "{n} sessions",
			"actions.workspace.aria": "Workspace actions for {name}",
			"actions.session.aria": "Session actions for {name}",
			"actions.archive": "Archive",
			"actions.unarchive": "Unarchive",
			"actions.pin": "Pin",
			"actions.unpin": "Unpin",
			"actions.newSession": "New session",
			"actions.newSession.aria": "New session in {name}",
			"status.running": "Running",
			"status.subagentsRunning.one": "{n} subagent running",
			"status.subagentsRunning.other": "{n} subagents running",
			"status.idle": "Idle",
			"status.waitingApproval": "Waiting for approval",
			"status.planReview": "Plan awaiting review",
			"status.waitingAnswer": "Waiting for answer",
			"status.compact.approval": "Approval",
			"status.compact.planReview": "Plan review",
			"status.compact.answer": "Answer",
			"status.completed": "Completed",
			"hover.created": "Created {time}",
			"hover.copied": "Copied",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "now",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "{t} ago"
		};
		/** Japanese copy, checked against the English keys. */
		const ja = {
			"defaultWorkspace.failed": "デフォルトのワークスペースを作成できません。ワークスペースを選択してフォルダーを選んでください。",
			"draft.workspaceRequired": "先にワークスペースを選択してください。",
			"draft.initializationFailed": "下書きを埋め込めませんでした。しばらくしてからもう一度お試しください。",
			"group.ungrouped": "グループなし",
			"session.new": "新しいセッション",
			"session.untitled": "無題",
			"shortcut.noSession": "先にセッションを選択してください",
			"shortcut.noPicker": "ディレクトリピッカーを利用できません",
			"shortcut.directoryBusy": "ワークスペースを選択または追加しています",
			"shortcut.noCompletedTurn": "このセッションには完了したターンがありません",
			"shortcut.forkFailed": "セッションをフォークできませんでした。もう一度お試しください。",
			"section.workspaces": "ワークスペース",
			"section.sessions": "セッション",
			"viewOptions.label": "表示オプション",
			"groupBy.label": "グループ化",
			"groupBy.workspace": "ワークスペース",
			"groupBy.workspaceTree": "ワークスペースツリー",
			"groupBy.flat": "1つのリスト",
			"orderBy.label": "並び順",
			"orderBy.manual": "手動",
			"orderBy.updated": "最終更新",
			"filterBy.label": "セッションを絞り込む",
			"viewOptions.hideArchived": "アーカイブを非表示",
			"viewOptions.showArchived": "すべての会話（アーカイブを表示）",
			"viewOptions.onlyArchived": "アーカイブのみ",
			"sessions.expand": "さらに{n}件のセッションを表示",
			"sessions.collapse": "折りたたむ",
			"empty.none": "セッションはまだありません",
			"empty.noneArchived": "アーカイブされたセッションはまだありません",
			"empty.viewOthers": "他のセッションを表示",
			"empty.noMatches": "一致なし",
			"workspace.add": "ワークスペースを追加",
			"search.sessions.aria": "セッションを検索",
			"search.placeholder": "セッション名を検索",
			"search.clear": "検索をクリア",
			"search.results.aria": "検索結果",
			"search.pending": "セッション履歴を検索中…",
			"search.noMatches": "一致するセッションはありません",
			"search.hasMore": "最初の{n}件の結果を表示しています。検索を絞り込んでください。",
			"menu.addWorkspace": "ワークスペースを追加…",
			"picker.loading": "ワークスペースを読み込み中…",
			"conflict.named": "「{name}」という名前のワークスペースは既に存在します。",
			"folderError.title": "フォルダーを開けませんでした",
			"folderError.retry": "選び直す",
			"rename": "名前を変更",
			"rename.workspace.title": "ワークスペース名を変更",
			"rename.session.title": "セッション名を変更",
			"field.workspaceName": "ワークスペース名",
			"field.sessionName": "セッション名",
			"delete.workspace": "ワークスペースを削除",
			"delete.desc": "「{name}」をワークスペース一覧から削除します。フォルダとセッションログは保持されます。このワークスペースのセッションは「未分類」に表示されます。",
			"delete.pending": "ワークスペースを削除中…",
			"menu.fork": "セッションをフォーク",
			"menu.archiveSession": "セッションをアーカイブ",
			"menu.unarchiveSession": "セッションのアーカイブを解除",
			"menu.pinSession": "セッションをピン留め",
			"menu.unpinSession": "セッションのピン留めを解除",
			"menu.sessionId": "セッションIDをコピー",
			"toast.sessionIdCopied": "セッションIDをコピーしました",
			"toast.sessionIdCopyFailed": "コピーに失敗しました。もう一度お試しください。",
			"row.archived": "アーカイブ済み",
			"row.pinned": "ピン留め済み",
			"toast.archivedNotOpenable": "アーカイブ済みセッションは開けません。アーカイブを解除して表示してください。",
			"toast.archived": "セッションをアーカイブしました。",
			"toast.stoppedAndArchived": "セッションを停止してアーカイブしました。",
			"archive.confirm.title": "このセッションを停止してアーカイブしますか？",
			"archive.confirm.desc": "「{title}」には進行中の作業があります。アーカイブするとまず停止されます。セッションは後からサイドバーの「すべての会話（アーカイブを表示）」フィルターで復元できますが、停止された作業は自動的に再開されません。",
			"archive.confirm.activity": "停止される作業",
			"archive.confirm.turn": "進行中のターン",
			"archive.confirm.subagents.one": "実行中のサブエージェント {n} 件: {names}",
			"archive.confirm.subagents.other": "実行中のサブエージェント {n} 件: {names}",
			"archive.confirm.jobs.one": "バックグラウンドジョブ {n} 件: {names}",
			"archive.confirm.jobs.other": "バックグラウンドジョブ {n} 件: {names}",
			"archive.confirm.schedules.one": "スケジュールされたリマインダー {n} 件: {names}",
			"archive.confirm.schedules.other": "スケジュールされたリマインダー {n} 件: {names}",
			"archive.confirm.other.one": "その他の作業 {n} 件（{kind}）",
			"archive.confirm.other.other": "その他の作業 {n} 件（{kind}）",
			"archive.confirm.listSeparator": "、",
			"archive.confirm.action": "停止してアーカイブ",
			"archive.confirm.pending": "停止してアーカイブ中…",
			"toast.archivedUndo": "元に戻す",
			"toast.archivedOr": " または ",
			"toast.archivedFilter": "アーカイブ済みセッションを絞り込む",
			"toast.pinFailed": "ピン留めに失敗しました。後でもう一度お試しください。",
			"toast.unpinFailed": "ピン留めの解除に失敗しました。後でもう一度お試しください。",
			"toast.createFailed": "新しいセッションの作成に失敗しました: {message}",
			"toast.forkRequiresOpen": "ブランチを作成する前に、移行を完了するため元のセッションを開いてください。",
			"toast.openForkSource": "元のセッションを開く",
			"sessions.count.one": "セッション {n} 件",
			"sessions.count.other": "セッション {n} 件",
			"actions.workspace.aria": "{name} のワークスペース操作",
			"actions.session.aria": "{name} のセッション操作",
			"actions.archive": "アーカイブ",
			"actions.unarchive": "アーカイブを解除",
			"actions.pin": "ピン留め",
			"actions.unpin": "ピン留めを解除",
			"actions.newSession": "新しいセッション",
			"actions.newSession.aria": "{name} で新しいセッション",
			"status.running": "実行中",
			"status.subagentsRunning.one": "サブエージェント {n} 件が実行中",
			"status.subagentsRunning.other": "サブエージェント {n} 件が実行中",
			"status.idle": "待機中",
			"status.waitingApproval": "承認待ち",
			"status.planReview": "計画のレビュー待ち",
			"status.waitingAnswer": "回答待ち",
			"status.compact.approval": "承認",
			"status.compact.planReview": "計画レビュー",
			"status.compact.answer": "回答",
			"status.completed": "完了",
			"hover.created": "作成日時 {time}",
			"hover.copied": "コピーしました",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "今",
			"time.minutes": "{n}分",
			"time.hours": "{n}時間",
			"time.days": "{n}日",
			"time.months": "{n}か月",
			"time.years": "{n}年",
			"time.ago": "{t}前"
		};
		/** Spanish dictionary, checked against the English keys. */
		const es = {
			"defaultWorkspace.failed": "No se puede crear el espacio de trabajo predeterminado. Utilice Elegir espacio de trabajo para seleccionar una carpeta.",
			"draft.workspaceRequired": "Elija un espacio de trabajo primero.",
			"draft.initializationFailed": "No se pudo completar el borrador. Inténtelo de nuevo en breve.",
			"group.ungrouped": "Desagrupados",
			"session.new": "Nueva sesión",
			"session.untitled": "Sin título",
			"shortcut.noSession": "Seleccione una sesión primero",
			"shortcut.noPicker": "Selector de directorio no disponible",
			"shortcut.directoryBusy": "Seleccionar o agregar un espacio de trabajo",
			"shortcut.noCompletedTurn": "Esta sesión no tiene turno completo",
			"shortcut.forkFailed": "No se pudo bifurcar la sesión. Intentar otra vez.",
			"section.workspaces": "Espacios de trabajo",
			"section.sessions": "Sesiones",
			"viewOptions.label": "Ver opciones",
			"groupBy.label": "Agrupar por",
			"groupBy.workspace": "Espacio de trabajo",
			"groupBy.workspaceTree": "Árbol del espacio de trabajo",
			"groupBy.flat": "en una lista",
			"orderBy.label": "Ordenar por",
			"orderBy.manual": "manuales",
			"orderBy.updated": "Última actualización",
			"filterBy.label": "Filtrar sesiones",
			"viewOptions.hideArchived": "Ocultar archivado",
			"viewOptions.showArchived": "Todas las conversaciones (mostrar archivadas)",
			"viewOptions.onlyArchived": "Sólo archivado",
			"sessions.expand": "Mostrar {n} más sesiones",
			"sessions.collapse": "Mostrar menos",
			"empty.none": "Aún no hay sesiones",
			"empty.noneArchived": "Aún no hay sesiones archivadas",
			"empty.viewOthers": "Ver otras sesiones",
			"empty.noMatches": "No hay coincidencias",
			"workspace.add": "Agregar espacio de trabajo",
			"search.sessions.aria": "Buscar sesiones",
			"search.placeholder": "Buscar nombres de sesiones",
			"search.clear": "Borrar búsqueda",
			"search.results.aria": "Resultados de la búsqueda",
			"search.pending": "Buscando el historial de sesiones…",
			"search.noMatches": "No hay sesiones coincidentes",
			"search.hasMore": "Mostrando los primeros resultados de {n}. Limita tu búsqueda.",
			"menu.addWorkspace": "Agregar espacio de trabajo…",
			"picker.loading": "Cargando espacios de trabajo…",
			"conflict.named": "Ya existe un espacio de trabajo denominado \"{name}\".",
			"folderError.title": "No se pudo abrir la carpeta",
			"folderError.retry": "Elige de nuevo",
			"rename": "Cambiar nombre",
			"rename.workspace.title": "Cambiar nombre del espacio de trabajo",
			"rename.session.title": "Cambiar nombre de sesión",
			"field.workspaceName": "Nombre del espacio de trabajo",
			"field.sessionName": "Nombre de la sesión",
			"delete.workspace": "Eliminar espacio de trabajo",
			"delete.desc": "Esto elimina \"{name}\" de la lista de espacios de trabajo. Se conservarán los registros de carpetas y sesiones. Sus sesiones aparecerán en Desagrupadas.",
			"delete.pending": "Eliminando espacio de trabajo…",
			"menu.fork": "Crear una bifurcación de la sesión",
			"menu.archiveSession": "Sesión de archivo",
			"menu.unarchiveSession": "Desarchivar sesión",
			"menu.pinSession": "Fijar sesión",
			"menu.unpinSession": "Desfijar sesión",
			"menu.sessionId": "Copiar ID de sesión",
			"toast.sessionIdCopied": "ID de sesión copiada",
			"toast.sessionIdCopyFailed": "La copia falló. Intentar otra vez.",
			"row.archived": "Archivado",
			"row.pinned": "Fijado",
			"toast.archivedNotOpenable": "Las sesiones archivadas no se pueden abrir. Desarchivarlo para verlo.",
			"toast.archived": "Sesión archivada. tu puedes ",
			"toast.stoppedAndArchived": "Sesión detenida y archivada. tu puedes ",
			"archive.confirm.title": "¿Detener y archivar esta sesión?",
			"archive.confirm.desc": "“{title}” todavía tiene trabajo en progreso. Archivarlo lo detiene primero; puedes restaurar la sesión más tarde desde el filtro “Todas las conversaciones (mostrar archivadas)” en la barra lateral, y el trabajo detenido no se reanudará por sí solo.",
			"archive.confirm.activity": "Trabajo que será detenido",
			"archive.confirm.turn": "El turno en curso",
			"archive.confirm.subagents.one": "{n} ejecutando subagente: {names}",
			"archive.confirm.subagents.other": "{n} ejecutando subagentes: {names}",
			"archive.confirm.jobs.one": "Trabajo en segundo plano {n}: {names}",
			"archive.confirm.jobs.other": "Trabajos en segundo plano {n}: {names}",
			"archive.confirm.schedules.one": "Recordatorio programado {n}: {names}",
			"archive.confirm.schedules.other": "{n} recordatorios programados: {names}",
			"archive.confirm.other.one": "{n} otro elemento de trabajo ({kind})",
			"archive.confirm.other.other": "{n} otros elementos de trabajo ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Detener y archivar",
			"archive.confirm.pending": "Deteniendo y archivando…",
			"toast.archivedUndo": "deshacer",
			"toast.archivedOr": " o ",
			"toast.archivedFilter": "filtrar sesiones archivadas",
			"toast.pinFailed": "No se pudo fijar. Inténtalo de nuevo más tarde.",
			"toast.unpinFailed": "No se pudo desfijar. Inténtalo de nuevo más tarde.",
			"toast.createFailed": "Nueva sesión falló: {message}",
			"toast.forkRequiresOpen": "Abra la sesión original para completar la migración antes de crear una rama.",
			"toast.openForkSource": "Abrir sesión original",
			"sessions.count.one": "Sesión {n}",
			"sessions.count.other": "Sesiones {n}",
			"actions.workspace.aria": "Acciones del espacio de trabajo para {name}",
			"actions.session.aria": "Acciones de sesión para {name}",
			"actions.archive": "Archivo",
			"actions.unarchive": "Desarchivar",
			"actions.pin": "Fijar",
			"actions.unpin": "Desfijar",
			"actions.newSession": "Nueva sesión",
			"actions.newSession.aria": "Nueva sesión en {name}",
			"status.running": "corriendo",
			"status.subagentsRunning.one": "Subagente {n} ejecutándose",
			"status.subagentsRunning.other": "Subagentes {n} ejecutándose",
			"status.idle": "inactivo",
			"status.waitingApproval": "Esperando aprobación",
			"status.planReview": "Plan pendiente de revisión",
			"status.waitingAnswer": "esperando respuesta",
			"status.compact.approval": "Aprobación",
			"status.compact.planReview": "Revisión del plan",
			"status.compact.answer": "respuesta",
			"status.completed": "Completado",
			"hover.created": "Creado {time}",
			"hover.copied": "Copiado",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "ahora",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "Hace {t}"
		};
		/** French dictionary, checked against the English keys. */
		const fr = {
			"defaultWorkspace.failed": "Impossible de créer un espace de travail par défaut. Utilisez Choisir un espace de travail pour sélectionner un dossier.",
			"draft.workspaceRequired": "Choisissez d'abord un espace de travail.",
			"draft.initializationFailed": "Impossible de remplir le projet. Veuillez réessayer sous peu.",
			"group.ungrouped": "Non groupé",
			"session.new": "Nouvelle séance",
			"session.untitled": "Sans titre",
			"shortcut.noSession": "Sélectionnez d'abord une session",
			"shortcut.noPicker": "Sélecteur de répertoire indisponible",
			"shortcut.directoryBusy": "Sélection ou ajout d'un espace de travail",
			"shortcut.noCompletedTurn": "Cette session n'a pas de tour terminé",
			"shortcut.forkFailed": "Impossible de bifurquer la session. Essayer à nouveau.",
			"section.workspaces": "Espaces de travail",
			"section.sessions": "Séances",
			"viewOptions.label": "Afficher les options",
			"groupBy.label": "Regrouper par",
			"groupBy.workspace": "Espace de travail",
			"groupBy.workspaceTree": "Arborescence de l'espace de travail",
			"groupBy.flat": "Dans une liste",
			"orderBy.label": "Commander par",
			"orderBy.manual": "Manuel",
			"orderBy.updated": "Dernière mise à jour",
			"filterBy.label": "Filtrer les sessions",
			"viewOptions.hideArchived": "Masquer les archives",
			"viewOptions.showArchived": "Toutes les conversations (afficher les archives)",
			"viewOptions.onlyArchived": "Archivé uniquement",
			"sessions.expand": "Afficher {n} plus de sessions",
			"sessions.collapse": "Afficher moins",
			"empty.none": "Aucune séance pour l'instant",
			"empty.noneArchived": "Aucune session archivée pour l'instant",
			"empty.viewOthers": "Voir les autres séances",
			"empty.noMatches": "Aucune correspondance",
			"workspace.add": "Ajouter un espace de travail",
			"search.sessions.aria": "Rechercher des sessions",
			"search.placeholder": "Rechercher des noms de sessions",
			"search.clear": "Effacer la recherche",
			"search.results.aria": "Résultats de la recherche",
			"search.pending": "Recherche dans l'historique des sessions…",
			"search.noMatches": "Aucune session correspondante",
			"search.hasMore": "Affichage des premiers résultats {n}. Affinez votre recherche.",
			"menu.addWorkspace": "Ajouter un espace de travail…",
			"picker.loading": "Chargement des espaces de travail…",
			"conflict.named": "Un espace de travail nommé «\xA0{name}\xA0» existe déjà.",
			"folderError.title": "Impossible d'ouvrir le dossier",
			"folderError.retry": "Choisir à nouveau",
			"rename": "Renommer",
			"rename.workspace.title": "Renommer l'espace de travail",
			"rename.session.title": "Renommer la session",
			"field.workspaceName": "Nom de l'espace de travail",
			"field.sessionName": "Nom de la séance",
			"delete.workspace": "Supprimer l'espace de travail",
			"delete.desc": "Cela supprime «\xA0{name}\xA0» de la liste des espaces de travail. Les journaux de dossiers et de sessions seront conservés. Ses sessions apparaîtront sous Non groupées.",
			"delete.pending": "Suppression de l'espace de travail…",
			"menu.fork": "Créer une branche de la session",
			"menu.archiveSession": "Séance d'archivage",
			"menu.unarchiveSession": "Session de désarchivage",
			"menu.pinSession": "Épingler la session",
			"menu.unpinSession": "Désépingler la session",
			"menu.sessionId": "Copier l'ID de session",
			"toast.sessionIdCopied": "ID de session copié",
			"toast.sessionIdCopyFailed": "La copie a échoué. Essayer à nouveau.",
			"row.archived": "Archivé",
			"row.pinned": "Épinglé",
			"toast.archivedNotOpenable": "Les sessions archivées ne peuvent pas être ouvertes. Désarchivez-le pour le visualiser.",
			"toast.archived": "Séance archivée. Vous pouvez ",
			"toast.stoppedAndArchived": "Session arrêtée et archivée. Vous pouvez ",
			"archive.confirm.title": "Arrêter et archiver cette session\xA0?",
			"archive.confirm.desc": "«\xA0{title}\xA0» a encore des travaux en cours. L'archivage l'arrête en premier\xA0; vous pouvez restaurer la session plus tard à partir du filtre « Toutes les conversations (afficher les archives) » dans la barre latérale, et le travail arrêté ne reprendra pas de lui-même.",
			"archive.confirm.activity": "Travaux qui seront arrêtés",
			"archive.confirm.turn": "Le tour en cours",
			"archive.confirm.subagents.one": "Sous-agent en cours d'exécution {n}\xA0: {names}",
			"archive.confirm.subagents.other": "{n} exécutant des sous-agents\xA0: {names}",
			"archive.confirm.jobs.one": "Travail en arrière-plan {n}\xA0: {names}",
			"archive.confirm.jobs.other": "Travaux en arrière-plan {n}\xA0: {names}",
			"archive.confirm.schedules.one": "Rappel programmé {n}\xA0: {names}",
			"archive.confirm.schedules.other": "Rappels programmés {n}\xA0: {names}",
			"archive.confirm.other.one": "{n} autre élément de travail ({kind})",
			"archive.confirm.other.other": "{n} autres éléments de travail ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Arrêter et archiver",
			"archive.confirm.pending": "Arrêt et archivage…",
			"toast.archivedUndo": "annuler",
			"toast.archivedOr": " ou ",
			"toast.archivedFilter": "filtrer les sessions archivées",
			"toast.pinFailed": "L’épinglage a échoué. Réessayez plus tard.",
			"toast.unpinFailed": "Impossible de désépingler. Réessayez plus tard.",
			"toast.createFailed": "Échec de la nouvelle session\xA0: {message}",
			"toast.forkRequiresOpen": "Ouvrez la session d'origine pour terminer la migration avant de créer une branche.",
			"toast.openForkSource": "Ouvrir la session originale",
			"sessions.count.one": "Séance {n}",
			"sessions.count.other": "Séances {n}",
			"actions.workspace.aria": "Actions de l'espace de travail pour {name}",
			"actions.session.aria": "Actions de session pour {name}",
			"actions.archive": "Archiver",
			"actions.unarchive": "Désarchiver",
			"actions.pin": "Épingler",
			"actions.unpin": "Désépingler",
			"actions.newSession": "Nouvelle séance",
			"actions.newSession.aria": "Nouvelle séance dans {name}",
			"status.running": "Courir",
			"status.subagentsRunning.one": "Sous-agent {n} en cours d'exécution",
			"status.subagentsRunning.other": "Sous-agents {n} en cours d'exécution",
			"status.idle": "Inactif",
			"status.waitingApproval": "En attente d'approbation",
			"status.planReview": "Plan en attente d'examen",
			"status.waitingAnswer": "En attente de réponse",
			"status.compact.approval": "Approbation",
			"status.compact.planReview": "Révision des plans",
			"status.compact.answer": "Réponse",
			"status.completed": "Terminé",
			"hover.created": "Créé {time}",
			"hover.copied": "Copié",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "maintenant",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "Il y a {t}"
		};
		/** German dictionary, checked against the English keys. */
		const de = {
			"defaultWorkspace.failed": "Der Standardarbeitsbereich kann nicht erstellt werden. Verwenden Sie „Arbeitsbereich auswählen“, um einen Ordner auszuwählen.",
			"draft.workspaceRequired": "Wählen Sie zunächst einen Arbeitsbereich.",
			"draft.initializationFailed": "Der Entwurf konnte nicht ausgefüllt werden. Bitte versuchen Sie es in Kürze noch einmal.",
			"group.ungrouped": "Nicht gruppiert",
			"session.new": "Neue Sitzung",
			"session.untitled": "Ohne Titel",
			"shortcut.noSession": "Wählen Sie zunächst eine Sitzung aus",
			"shortcut.noPicker": "Verzeichnisauswahl nicht verfügbar",
			"shortcut.directoryBusy": "Auswählen oder Hinzufügen eines Arbeitsbereichs",
			"shortcut.noCompletedTurn": "Diese Sitzung hat keine abgeschlossene Runde",
			"shortcut.forkFailed": "Die Sitzung konnte nicht aufgeteilt werden. Versuchen Sie es erneut.",
			"section.workspaces": "Arbeitsbereiche",
			"section.sessions": "Sitzungen",
			"viewOptions.label": "Optionen anzeigen",
			"groupBy.label": "Gruppieren nach",
			"groupBy.workspace": "WorkSpace",
			"groupBy.workspaceTree": "Arbeitsbereichsbaum",
			"groupBy.flat": "In einer Liste",
			"orderBy.label": "Bestellen nach",
			"orderBy.manual": "Handbuch",
			"orderBy.updated": "Zuletzt aktualisiert",
			"filterBy.label": "Sitzungen filtern",
			"viewOptions.hideArchived": "Archiviert ausblenden",
			"viewOptions.showArchived": "Alle Gespräche (archiviert anzeigen)",
			"viewOptions.onlyArchived": "Nur archiviert",
			"sessions.expand": "Weitere Sitzungen anzeigen {n}",
			"sessions.collapse": "Weniger anzeigen",
			"empty.none": "Noch keine Sitzungen",
			"empty.noneArchived": "Noch keine archivierten Sitzungen",
			"empty.viewOthers": "Andere Sitzungen anzeigen",
			"empty.noMatches": "Keine Übereinstimmungen",
			"workspace.add": "Arbeitsbereich hinzufügen",
			"search.sessions.aria": "Sitzungen suchen",
			"search.placeholder": "Suchen Sie nach Sitzungsnamen",
			"search.clear": "Suche löschen",
			"search.results.aria": "Suchergebnisse",
			"search.pending": "Sitzungsverlauf wird durchsucht…",
			"search.noMatches": "Keine passenden Sitzungen",
			"search.hasMore": "Zeigt die ersten {n}-Ergebnisse. Grenzen Sie Ihre Suche ein.",
			"menu.addWorkspace": "Arbeitsbereich hinzufügen…",
			"picker.loading": "Arbeitsbereiche werden geladen…",
			"conflict.named": "Ein Arbeitsbereich mit dem Namen „{name}“ ist bereits vorhanden.",
			"folderError.title": "Der Ordner konnte nicht geöffnet werden",
			"folderError.retry": "Wählen Sie erneut",
			"rename": "Umbenennen",
			"rename.workspace.title": "Arbeitsbereich umbenennen",
			"rename.session.title": "Sitzung umbenennen",
			"field.workspaceName": "Name des Arbeitsbereichs",
			"field.sessionName": "Sitzungsname",
			"delete.workspace": "Arbeitsbereich löschen",
			"delete.desc": "Dadurch wird „{name}“ aus der Arbeitsbereichsliste entfernt. Die Ordner- und Sitzungsprotokolle werden aufbewahrt. Seine Sitzungen werden unter „Nicht gruppiert“ angezeigt.",
			"delete.pending": "Arbeitsbereich wird gelöscht…",
			"menu.fork": "Sitzung abzweigen",
			"menu.archiveSession": "Archivsitzung",
			"menu.unarchiveSession": "Sitzung dearchivieren",
			"menu.pinSession": "Sitzung anheften",
			"menu.unpinSession": "Sitzung lösen",
			"menu.sessionId": "Sitzungs-ID kopieren",
			"toast.sessionIdCopied": "Sitzungs-ID kopiert",
			"toast.sessionIdCopyFailed": "Der Kopiervorgang ist fehlgeschlagen. Versuchen Sie es erneut.",
			"row.archived": "Archiviert",
			"row.pinned": "Angepinnt",
			"toast.archivedNotOpenable": "Archivierte Sitzungen können nicht geöffnet werden. Entpacken Sie es zur Ansicht.",
			"toast.archived": "Sitzung archiviert. Du kannst ",
			"toast.stoppedAndArchived": "Sitzung gestoppt und archiviert. Du kannst ",
			"archive.confirm.title": "Diese Sitzung stoppen und archivieren?",
			"archive.confirm.desc": "„{title}“ ist noch in Arbeit. Die Archivierung stoppt es zunächst; Sie können die Sitzung später über den Filter „Alle Konversationen (archivierte anzeigen)“ in der Seitenleiste wiederherstellen, und die angehaltene Arbeit wird nicht von alleine fortgesetzt.",
			"archive.confirm.activity": "Arbeiten, die gestoppt werden",
			"archive.confirm.turn": "Die laufende Runde",
			"archive.confirm.subagents.one": "{n}, laufender Subagent: {names}",
			"archive.confirm.subagents.other": "{n}, auf dem Subagenten ausgeführt werden: {names}",
			"archive.confirm.jobs.one": "{n} Hintergrundjob: {names}",
			"archive.confirm.jobs.other": "{n} Hintergrundjobs: {names}",
			"archive.confirm.schedules.one": "{n} geplante Erinnerung: {names}",
			"archive.confirm.schedules.other": "{n} geplante Erinnerungen: {names}",
			"archive.confirm.other.one": "{n} sonstiger Arbeitsgegenstand ({kind})",
			"archive.confirm.other.other": "{n} sonstige Arbeiten ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Stoppen und archivieren",
			"archive.confirm.pending": "Stoppen und archivieren…",
			"toast.archivedUndo": "rückgängig machen",
			"toast.archivedOr": " oder ",
			"toast.archivedFilter": "Archivierte Sitzungen filtern",
			"toast.pinFailed": "Anheften fehlgeschlagen. Versuchen Sie es später erneut.",
			"toast.unpinFailed": "Lösen fehlgeschlagen. Versuchen Sie es später erneut.",
			"toast.createFailed": "Neue Sitzung fehlgeschlagen: {message}",
			"toast.forkRequiresOpen": "Öffnen Sie die ursprüngliche Sitzung, um die Migration abzuschließen, bevor Sie einen Zweig erstellen.",
			"toast.openForkSource": "Öffnen Sie die ursprüngliche Sitzung",
			"sessions.count.one": "{n}-Sitzung",
			"sessions.count.other": "{n}-Sitzungen",
			"actions.workspace.aria": "Arbeitsbereichsaktionen für {name}",
			"actions.session.aria": "Sitzungsaktionen für {name}",
			"actions.archive": "Archiv",
			"actions.unarchive": "Dearchivieren",
			"actions.pin": "Anheften",
			"actions.unpin": "Lösen",
			"actions.newSession": "Neue Sitzung",
			"actions.newSession.aria": "Neue Sitzung in {name}",
			"status.running": "Laufen",
			"status.subagentsRunning.one": "{n}-Subagent läuft",
			"status.subagentsRunning.other": "{n} Subagenten laufen",
			"status.idle": "Leerlauf",
			"status.waitingApproval": "Warten auf Genehmigung",
			"status.planReview": "Plan wartet auf Überprüfung",
			"status.waitingAnswer": "Warte auf Antwort",
			"status.compact.approval": "Zustimmung",
			"status.compact.planReview": "Planüberprüfung",
			"status.compact.answer": "Antwort",
			"status.completed": "Abgeschlossen",
			"hover.created": "Erstellt {time}",
			"hover.copied": "Kopiert",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "jetzt",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "Vor {t}"
		};
		/** Russian dictionary, checked against the English keys. */
		const ru = {
			"defaultWorkspace.failed": "Невозможно создать рабочую область по умолчанию. Используйте «Выбрать рабочее пространство», чтобы выбрать папку.",
			"draft.workspaceRequired": "Сначала выберите рабочее место.",
			"draft.initializationFailed": "Не удалось заполнить черновик. Пожалуйста, повторите попытку в ближайшее время.",
			"group.ungrouped": "Разгруппировано",
			"session.new": "Новая сессия",
			"session.untitled": "Без названия",
			"shortcut.noSession": "Сначала выберите сеанс",
			"shortcut.noPicker": "Выбор каталога недоступен.",
			"shortcut.directoryBusy": "Выбор или добавление рабочего пространства",
			"shortcut.noCompletedTurn": "В этой сессии нет завершенных ходов",
			"shortcut.forkFailed": "Не удалось разветвить сеанс. Попробуйте еще раз.",
			"section.workspaces": "Рабочие пространства",
			"section.sessions": "Сессии",
			"viewOptions.label": "Посмотреть варианты",
			"groupBy.label": "Группировать по",
			"groupBy.workspace": "Рабочее пространство",
			"groupBy.workspaceTree": "Дерево рабочей области",
			"groupBy.flat": "В одном списке",
			"orderBy.label": "Заказать по",
			"orderBy.manual": "Руководство",
			"orderBy.updated": "Последнее обновление",
			"filterBy.label": "Фильтровать сеансы",
			"viewOptions.hideArchived": "Скрыть в архиве",
			"viewOptions.showArchived": "Все разговоры (показать в архиве)",
			"viewOptions.onlyArchived": "Только в архиве",
			"sessions.expand": "Показать больше сеансов {n}",
			"sessions.collapse": "Показать меньше",
			"empty.none": "Сеансов пока нет",
			"empty.noneArchived": "Архивированных сессий пока нет",
			"empty.viewOthers": "Посмотреть другие сессии",
			"empty.noMatches": "Нет совпадений",
			"workspace.add": "Добавить рабочую область",
			"search.sessions.aria": "Поиск сеансов",
			"search.placeholder": "Поиск названий сеансов",
			"search.clear": "Очистить поиск",
			"search.results.aria": "Результаты поиска",
			"search.pending": "Поиск истории сеансов…",
			"search.noMatches": "Нет подходящих сеансов",
			"search.hasMore": "Показаны первые результаты {n}. Сузьте область поиска.",
			"menu.addWorkspace": "Добавить рабочее пространство…",
			"picker.loading": "Загрузка рабочих областей…",
			"conflict.named": "Рабочая область с именем «{name}» уже существует.",
			"folderError.title": "Не удалось открыть папку",
			"folderError.retry": "Выбрать еще раз",
			"rename": "Переименовать",
			"rename.workspace.title": "Переименовать рабочую область",
			"rename.session.title": "Переименовать сеанс",
			"field.workspaceName": "Имя рабочей области",
			"field.sessionName": "Имя сеанса",
			"delete.workspace": "Удалить рабочую область",
			"delete.desc": "Это удалит «{name}» из списка рабочей области. Журналы папок и сеансов будут сохранены. Его сеансы появятся в разделе «Разгруппировано».",
			"delete.pending": "Удаление рабочей области…",
			"menu.fork": "Создать ответвление сеанса",
			"menu.archiveSession": "Архив сеанса",
			"menu.unarchiveSession": "Разархивировать сеанс",
			"menu.pinSession": "Закрепить сеанс",
			"menu.unpinSession": "Открепить сеанс",
			"menu.sessionId": "Копировать идентификатор сеанса",
			"toast.sessionIdCopied": "Идентификатор сеанса скопирован.",
			"toast.sessionIdCopyFailed": "Копировать не удалось. Попробуйте еще раз.",
			"row.archived": "В архиве",
			"row.pinned": "Закреплено",
			"toast.archivedNotOpenable": "Архивированные сеансы невозможно открыть. Разархивируйте его для просмотра.",
			"toast.archived": "Сессия заархивирована. Вы можете ",
			"toast.stoppedAndArchived": "Сеанс остановлен и заархивирован. Вы можете ",
			"archive.confirm.title": "Остановить и заархивировать этот сеанс?",
			"archive.confirm.desc": "Над «{title}» все еще ведется работа. Архивирование останавливает его первым; восстановить сессию можно позже из фильтра «Все разговоры (показать в архиве)» в боковой панели, при этом остановленная работа не возобновится сама по себе.",
			"archive.confirm.activity": "Работа, которая будет остановлена",
			"archive.confirm.turn": "Текущий ход",
			"archive.confirm.subagents.one": "{n} работающий субагент: {names}",
			"archive.confirm.subagents.other": "{n} работающие субагенты: {names}",
			"archive.confirm.jobs.one": "{n} фоновое задание: {names}",
			"archive.confirm.jobs.other": "{n} фоновые задания: {names}",
			"archive.confirm.schedules.one": "Запланированное напоминание {n}: {names}",
			"archive.confirm.schedules.other": "Запланированные напоминания {n}: {names}",
			"archive.confirm.other.one": "{n} другой элемент работы ({kind})",
			"archive.confirm.other.other": "{n} прочие работы ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Остановить и заархивировать",
			"archive.confirm.pending": "Остановка и архивирование…",
			"toast.archivedUndo": "отменить",
			"toast.archivedOr": " или ",
			"toast.archivedFilter": "фильтровать архивированные сеансы",
			"toast.pinFailed": "Не удалось закрепить. Повторите попытку позже.",
			"toast.unpinFailed": "Не удалось открепить. Повторите попытку позже.",
			"toast.createFailed": "Не удалось создать новый сеанс: {message}.",
			"toast.forkRequiresOpen": "Откройте исходный сеанс, чтобы завершить миграцию, прежде чем создавать ветку.",
			"toast.openForkSource": "Открыть исходный сеанс",
			"sessions.count.one": "Сеанс {n}",
			"sessions.count.other": "Сессии {n}",
			"actions.workspace.aria": "Действия рабочей области для {name}",
			"actions.session.aria": "Действия сеанса для {name}",
			"actions.archive": "Архив",
			"actions.unarchive": "Разархивировать",
			"actions.pin": "Закрепить",
			"actions.unpin": "Открепить",
			"actions.newSession": "Новая сессия",
			"actions.newSession.aria": "Новая сессия в {name}",
			"status.running": "Бег",
			"status.subagentsRunning.one": "Субагент {n} работает",
			"status.subagentsRunning.other": "Субагенты {n} работают",
			"status.idle": "Простой",
			"status.waitingApproval": "Ожидание одобрения",
			"status.planReview": "План ожидает рассмотрения",
			"status.waitingAnswer": "Ожидание ответа",
			"status.compact.approval": "Одобрение",
			"status.compact.planReview": "Обзор плана",
			"status.compact.answer": "Ответ",
			"status.completed": "Завершено",
			"hover.created": "Создано {time}",
			"hover.copied": "Скопировано",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "сейчас",
			"time.minutes": "{n}мин",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n}mo",
			"time.years": "{n}y",
			"time.ago": "{t} назад"
		};
		/** Portuguese dictionary, checked against the English keys. */
		const pt = {
			"defaultWorkspace.failed": "Não foi possível criar o espaço de trabalho padrão. Use Escolher espaço de trabalho para selecionar uma pasta.",
			"draft.workspaceRequired": "Escolha um espaço de trabalho primeiro.",
			"draft.initializationFailed": "Não foi possível preencher o rascunho. Por favor, tente novamente em breve.",
			"group.ungrouped": "Desagrupado",
			"session.new": "Nova sessão",
			"session.untitled": "Sem título",
			"shortcut.noSession": "Selecione uma sessão primeiro",
			"shortcut.noPicker": "Seletor de diretório indisponível",
			"shortcut.directoryBusy": "Selecionando ou adicionando um espaço de trabalho",
			"shortcut.noCompletedTurn": "Esta sessão não tem turno concluído",
			"shortcut.forkFailed": "Não foi possível bifurcar a sessão. Tente novamente.",
			"section.workspaces": "Espaços de trabalho",
			"section.sessions": "Sessões",
			"viewOptions.label": "Ver opções",
			"groupBy.label": "Agrupar por",
			"groupBy.workspace": "Espaço de trabalho",
			"groupBy.workspaceTree": "Árvore do espaço de trabalho",
			"groupBy.flat": "Em uma lista",
			"orderBy.label": "Encomendar por",
			"orderBy.manual": "Manuais",
			"orderBy.updated": "Última atualização",
			"filterBy.label": "Filtrar sessões",
			"viewOptions.hideArchived": "Ocultar arquivado",
			"viewOptions.showArchived": "Todas as conversas (mostrar arquivadas)",
			"viewOptions.onlyArchived": "Somente arquivado",
			"sessions.expand": "Mostrar mais {n} sessões",
			"sessions.collapse": "Mostrar menos",
			"empty.none": "Ainda não há sessões",
			"empty.noneArchived": "Ainda não há sessões arquivadas",
			"empty.viewOthers": "Ver outras sessões",
			"empty.noMatches": "Nenhuma correspondência",
			"workspace.add": "Adicionar espaço de trabalho",
			"search.sessions.aria": "Buscar sessões",
			"search.placeholder": "Pesquisar nomes de sessões",
			"search.clear": "Limpar pesquisa",
			"search.results.aria": "Resultados da pesquisa",
			"search.pending": "Pesquisando histórico da sessão…",
			"search.noMatches": "Nenhuma sessão correspondente",
			"search.hasMore": "Mostrando os primeiros {n} resultados. Restrinja sua pesquisa.",
			"menu.addWorkspace": "Adicionar espaço de trabalho…",
			"picker.loading": "Carregando áreas de trabalho…",
			"conflict.named": "Já existe um espaço de trabalho chamado “{name}”.",
			"folderError.title": "Não foi possível abrir a pasta",
			"folderError.retry": "Escolha novamente",
			"rename": "Renomear",
			"rename.workspace.title": "Renomear espaço de trabalho",
			"rename.session.title": "Renomear sessão",
			"field.workspaceName": "Nome do espaço de trabalho",
			"field.sessionName": "Nome da sessão",
			"delete.workspace": "Excluir espaço de trabalho",
			"delete.desc": "Isso remove “{name}” da lista de espaços de trabalho. A pasta e os logs de sessão serão mantidos. Suas sessões aparecerão em Desagrupado.",
			"delete.pending": "Excluindo espaço de trabalho…",
			"menu.fork": "Bifurcar sessão",
			"menu.archiveSession": "Sessão de arquivamento",
			"menu.unarchiveSession": "Desarquivar sessão",
			"menu.pinSession": "Fixar sessão",
			"menu.unpinSession": "Desafixar sessão",
			"menu.sessionId": "Copiar ID da sessão",
			"toast.sessionIdCopied": "ID da sessão copiado",
			"toast.sessionIdCopyFailed": "Falha na cópia. Tente novamente.",
			"row.archived": "Arquivado",
			"row.pinned": "Fixado",
			"toast.archivedNotOpenable": "As sessões arquivadas não podem ser abertas. Desarquive-o para visualizar.",
			"toast.archived": "Sessão arquivada. Você pode ",
			"toast.stoppedAndArchived": "Sessão interrompida e arquivada. Você pode ",
			"archive.confirm.title": "Parar e arquivar esta sessão?",
			"archive.confirm.desc": "“{title}” ainda tem trabalho em andamento. O arquivamento interrompe primeiro; você pode restaurar a sessão posteriormente a partir do filtro “Todas as conversas (mostrar arquivadas)” na barra lateral, e o trabalho interrompido não será retomado por conta própria.",
			"archive.confirm.activity": "Obra que será interrompida",
			"archive.confirm.turn": "O turno em andamento",
			"archive.confirm.subagents.one": "{n} subagente em execução: {names}",
			"archive.confirm.subagents.other": "{n} executando subagentes: {names}",
			"archive.confirm.jobs.one": "{n} trabalho em segundo plano: {names}",
			"archive.confirm.jobs.other": "{n} trabalhos em segundo plano: {names}",
			"archive.confirm.schedules.one": "{n} lembrete programado: {names}",
			"archive.confirm.schedules.other": "{n} lembretes programados: {names}",
			"archive.confirm.other.one": "{n} outro item de trabalho ({kind})",
			"archive.confirm.other.other": "{n} outros itens de trabalho ({kind})",
			"archive.confirm.listSeparator": ", ",
			"archive.confirm.action": "Pare e arquive",
			"archive.confirm.pending": "Parando e arquivando…",
			"toast.archivedUndo": "desfazer",
			"toast.archivedOr": " ou ",
			"toast.archivedFilter": "filtrar sessões arquivadas",
			"toast.pinFailed": "Não foi possível fixar. Tente novamente mais tarde.",
			"toast.unpinFailed": "Não foi possível desafixar. Tente novamente mais tarde.",
			"toast.createFailed": "Falha na nova sessão: {message}",
			"toast.forkRequiresOpen": "Abra a sessão original para concluir a migração antes de criar uma ramificação.",
			"toast.openForkSource": "Abrir sessão original",
			"sessions.count.one": "{n} sessão",
			"sessions.count.other": "{n} sessões",
			"actions.workspace.aria": "Ações do espaço de trabalho para {name}",
			"actions.session.aria": "Ações de sessão para {name}",
			"actions.archive": "Arquivo",
			"actions.unarchive": "Desarquivar",
			"actions.pin": "Fixar",
			"actions.unpin": "Desafixar",
			"actions.newSession": "Nova sessão",
			"actions.newSession.aria": "Nova sessão em {name}",
			"status.running": "Correndo",
			"status.subagentsRunning.one": "{n} subagente em execução",
			"status.subagentsRunning.other": "{n} subagentes em execução",
			"status.idle": "Inativo",
			"status.waitingApproval": "Aguardando aprovação",
			"status.planReview": "Plano aguardando revisão",
			"status.waitingAnswer": "Esperando por resposta",
			"status.compact.approval": "Aprovação",
			"status.compact.planReview": "Revisão do plano",
			"status.compact.answer": "Resposta",
			"status.completed": "Concluído",
			"hover.created": "Criado {time}",
			"hover.copied": "Copiado",
			"date.ymd": "{y}-{m}-{d}",
			"time.now": "agora",
			"time.minutes": "{n}min",
			"time.hours": "{n}h",
			"time.days": "{n}d",
			"time.months": "{n} mês",
			"time.years": "{n}s",
			"time.ago": "{t} atrás"
		};
		//#endregion
		//#region src/client/index.ts
		/** Dictionary namespace owned by this plugin. */
		const NS = "workspace";
		/**
		* Required services (cordis fiber inject). The target slots are declared by
		* the ui-sidebar / ui-conversation applies, whose activation order relative
		* to this one is NOT constrained: dsh.client.inject edges are informational
		* (loading/prefetch metadata, never apply sequencing) and neither owner
		* provides a waitable service. apply therefore depends on each slot
		* declaration through `slots.inject()` instead of assuming order.
		*/
		const inject = [
			"slots",
			"sessions",
			"workspaces",
			"locale",
			"remote",
			"remote.directoryPicker",
			"layout",
			"shortcuts",
			"remoteAccess"
		];
		/**
		* Register the browser and picker once their slot declarations are on the
		* ledger. Inject factories return plain callbacks; data reads use the
		* framework's global hooks.
		* @param ctx - client root context.
		*/
		function apply(ctx) {
			const sessions = ctx.get("sessions");
			const workspaces = ctx.get("workspaces");
			const viewHandle = createWorkspaceViewStore();
			const viewInstance = viewHandle.create();
			const viewStore = {
				...viewHandle,
				create: () => viewInstance
			};
			const rowToast = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)(null);
			let toastSeq = 0;
			const notify = (toast) => {
				rowToast.set({
					...toast,
					seq: ++toastSeq
				});
			};
			const uiWorkspace = new UiWorkspaceService(ctx, ctx.remote.directoryPicker, workspaces, sessions, viewInstance.actions, notify);
			ctx.slots.provideRoot({
				hooks: { workspaces: workspaces.list },
				keyedHooks: { workspaceAccess: (workspaceId, action) => action === void 0 ? void 0 : ctx.remoteAccess.source("workspace", workspaceId, action) }
			});
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en,
				ja,
				es,
				fr,
				de,
				ru,
				pt
			}), "ui-workspace: dictionaries");
			const shortcutControls = createWorkspaceShortcutControls();
			const searchSessions = async (query, signal) => {
				const result = await sessions.search(query, signal);
				if (!result.ok) throw new Error(result.error.message);
				return result.value;
			};
			const flowSource = (hole) => ({
				getSnapshot: () => ctx.slots.entries(hole).length > 0,
				subscribe: (listener) => ctx.slots.subscribe(hole, listener)
			});
			const browserFlowSource = flowSource("sidebar.workspaces.directoryFlow");
			const hostInfo = {
				getSnapshot: () => ctx.remote.$host,
				subscribe: (listener) => ctx.on("connection/reset", listener)
			};
			const pickerFlowSource = flowSource("conversation.hero.workspace.directoryFlow");
			const openSession = (sessionId) => {
				uiWorkspace.openSession(sessionId);
			};
			const pinnedSet = derive(workspaces.list, (snapshot) => new Set(snapshot.pinnedSessionIds));
			const archivedSet = derive(workspaces.list, (snapshot) => new Set(snapshot.archivedSessionIds));
			const renameRequest = derive(shortcutControls.state, (state) => state.renameTarget);
			const archiveRequest = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)(null);
			const requestSessionRename = shortcutControls.rename;
			const unarchiveSession = (sessionId) => {
				uiWorkspace.unarchiveSession(sessionId).catch((reason) => {
					console.warn("session unarchive rejected:", reason);
				});
			};
			const renameSession = async (sessionId, title) => {
				const result = await sessions.using(sessionId, { source: "workspaceOperation" }, (reference) => reference.binding.session.rename(title));
				if (!result.ok) throw new Error(result.error.message);
			};
			const pinInjected = () => ({
				hooks: {
					pinned: pinnedSet,
					archived: archivedSet
				},
				pinSession: (sessionId) => {
					uiWorkspace.pinSession(sessionId).catch(() => {
						notify({ kind: "pinFailed" });
					});
				},
				unpinSession: (sessionId) => {
					uiWorkspace.unpinSession(sessionId).catch(() => {
						notify({ kind: "unpinFailed" });
					});
				}
			});
			const archiveInjected = () => ({
				hooks: { archived: archivedSet },
				archiveSession: (sessionId) => {
					uiWorkspace.archiveSession(sessionId).then(() => {
						notify({
							kind: "archived",
							sessionId
						});
					}).catch((reason) => {
						const activity = activeSessionRefusal(reason);
						if (activity === void 0) {
							console.warn("session archive rejected:", reason);
							return;
						}
						const displayTitle = sessions.list.getSnapshot().byId[sessionId]?.displayTitle ?? sessionId;
						archiveRequest.set({
							sessionId,
							displayTitle,
							activity
						});
					});
				},
				unarchiveSession
			});
			installWorkspaceShortcuts(ctx, uiWorkspace, shortcutControls, archiveInjected().archiveSession, (reason) => {
				notify({
					kind: "shortcutForkFailed",
					reason
				});
			});
			const archiveConfirmInjected = () => ({
				hooks: { archiveRequest },
				settleSessionArchive: () => {
					archiveRequest.set(null);
				},
				stopAndArchiveSession: async (sessionId) => {
					await uiWorkspace.archiveSession(sessionId, { stopActivity: true });
					notify({
						kind: "stoppedAndArchived",
						sessionId
					});
				}
			});
			const forkInjected = () => ({ forkSession: (sessionId) => {
				uiWorkspace.forkSession(sessionId, (childId) => {
					ctx.get("productAnalytics")?.track("branch_session_click", {
						session_id: childId,
						parent_session_id: sessionId,
						click_position: "sidebar"
					});
				}, { allowMigration: false }).catch((error) => {
					if (error instanceof Error && error.name === "SessionForkError" && error.rpcError.code === "session/migration-required") notify({
						kind: "forkRequiresOpen",
						sessionId
					});
				});
			} });
			const sessionIdInjected = () => ({ copySessionId: async (sessionId) => {
				notify({ kind: await (0, _deepseek_ai_dsh_client_ui_primitives.writeClipboard)(sessionId) ? "sessionIdCopied" : "sessionIdCopyFailed" });
			} });
			const renameInjected = () => ({ requestSessionRename });
			const renameDialogInjected = () => ({
				hooks: { renameRequest },
				settleSessionRename: shortcutControls.closeRename,
				renameSession
			});
			registerToasts(ctx, viewStore, {
				undoArchive: unarchiveSession,
				showArchived: () => {
					viewInstance.actions.setArchivedFilter("show");
				},
				openForkSource: (sessionId) => {
					if (workspaces.list.getSnapshot().archivedSessionIds.includes(sessionId)) {
						notify({ kind: "archivedNotOpenable" });
						return;
					}
					openSession(sessionId);
				}
			});
			const rowToastInjected = () => ({
				hooks: { toast: rowToast },
				dismissToast: () => {
					rowToast.set(null);
				}
			});
			const browserInjected = () => ({
				startSession: (workspaceId, options) => {
					uiWorkspace.startSession(workspaceId, options);
				},
				open: openSession,
				searchSessions,
				searchResultLimit: sessions.searchResultLimit,
				requestSessionRename,
				notifyArchivedNotOpenable: () => {
					notify({ kind: "archivedNotOpenable" });
				},
				renameWorkspace: async (workspaceId, title) => {
					await workspaces.rename(workspaceId, title);
				},
				deleteWorkspace: async (workspaceId) => {
					await workspaces.delete(workspaceId);
				},
				insertWorkspaceBefore: async (workspaceId, beforeWorkspaceId) => {
					await workspaces.insertBefore(workspaceId, beforeWorkspaceId);
				},
				unarchiveSession: async (sessionId) => {
					await uiWorkspace.unarchiveSession(sessionId);
				},
				createWorkspace: (input) => workspaces.create(input),
				requestSearch: shortcutControls.search,
				requestAddWorkspace: shortcutControls.add,
				closeAddWorkspace: shortcutControls.closeAdd,
				setDirectoryBusy: shortcutControls.directoryBusy,
				hooks: {
					directoryFlow: browserFlowSource,
					hostInfo,
					workspaceShortcuts: shortcutControls.state,
					shortcuts: ctx.shortcuts.catalog
				}
			});
			const pickerInjected = () => ({
				createWorkspace: (input) => workspaces.create(input),
				hooks: { directoryFlow: pickerFlowSource }
			});
			ctx.slots.inject("sidebar.workspaces", () => ctx.slots.register({
				name: "sidebar.workspaces",
				children: {
					"sidebar.workspaces.directoryFlow": {
						kind: "single",
						scope: "root"
					},
					"sidebar.workspaces.session.menu.item": {
						kind: "list",
						scope: "root",
						inject: { hooks: {
							menuOpenState: menuOpenStateFactory,
							shortcuts: ctx.shortcuts.catalog
						} }
					},
					"sidebar.workspaces.session.row.action": {
						kind: "list",
						scope: "root"
					},
					"sidebar.session.row.leading": {
						kind: "list",
						scope: "root",
						inline: true
					},
					"sidebar.session.row.trailing": {
						kind: "list",
						scope: "root",
						inline: true
					},
					"sidebar.session.row.hover": {
						kind: "list",
						scope: "root"
					}
				},
				store: viewStore,
				inject: browserInjected,
				locale: NS
			}, KeyuyuPond));
			ctx.slots.inject("sidebar.workspaces.session.menu.item", function* () {
				yield ctx.slots.register({
					name: "sidebar.workspaces.session.menu.item",
					id: "pin",
					order: 100,
					locale: NS,
					inject: pinInjected
				}, PinSessionMenuItem);
				yield ctx.slots.register({
					name: "sidebar.workspaces.session.menu.item",
					id: "rename",
					order: 200,
					locale: NS,
					inject: renameInjected
				}, RenameSessionMenuItem);
				yield ctx.slots.register({
					name: "sidebar.workspaces.session.menu.item",
					id: "fork",
					order: 300,
					locale: NS,
					inject: forkInjected
				}, ForkSessionMenuItem);
				yield ctx.slots.register({
					name: "sidebar.workspaces.session.menu.item",
					id: "archive",
					order: 400,
					locale: NS,
					inject: archiveInjected
				}, ArchiveSessionMenuItem);
				yield ctx.slots.register({
					name: "sidebar.workspaces.session.menu.item",
					id: "session-id",
					order: 450,
					locale: NS,
					inject: sessionIdInjected
				}, SessionIdMenuItem);
			});
			ctx.slots.inject("sidebar.workspaces.session.row.action", function* () {
				yield ctx.slots.register({
					name: "sidebar.workspaces.session.row.action",
					id: "archive",
					order: 100,
					locale: NS,
					inject: archiveInjected
				}, ArchiveSessionRowButton);
				yield ctx.slots.register({
					name: "sidebar.workspaces.session.row.action",
					id: "pin",
					order: 200,
					locale: NS,
					inject: pinInjected
				}, PinSessionRowButton);
			});
			ctx.slots.inject("shell.overlay", function* () {
				yield ctx.slots.register({
					name: "shell.overlay",
					id: "workspace.session-rename",
					locale: NS,
					inject: renameDialogInjected
				}, SessionRenameDialog);
				yield ctx.slots.register({
					name: "shell.overlay",
					id: "workspace.session-archive",
					locale: NS,
					inject: archiveConfirmInjected
				}, SessionArchiveConfirmDialog);
				yield ctx.slots.register({
					name: "shell.overlay",
					id: "workspace.row-toast",
					inject: rowToastInjected,
					children: { "workspace.toast": {
						kind: "keyed",
						scope: "root"
					} }
				}, RowActionToast);
			});
			ctx.slots.inject("conversation.hero.workspace", () => ctx.slots.register({
				name: "conversation.hero.workspace",
				children: { "conversation.hero.workspace.directoryFlow": {
					kind: "single",
					scope: "root"
				} },
				inject: pickerInjected,
				locale: NS
			}, WorkspacePicker));
		}
		/**
		* The activity a Host `workspace/session-active` refusal reported, or nothing
		* for any other failure. The class identity check goes by name: client plugin
		* bundles do not share error-class identity.
		*/
		function activeSessionRefusal(reason) {
			if (!(reason instanceof Error) || reason.name !== "WorkspaceArchiveError") return void 0;
			const { rpcError } = reason;
			return rpcError.code === "workspace/session-active" ? rpcError.details.activity : void 0;
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map