import { Service } from "@deepseek-ai/cordis";
import { SessionLogOffset, SessionSeq } from "@deepseek-ai/dsh-session";
//#region lib/types/index.js
/**
* Service Definition and drive registry for the session-projection capability seam: the merge-extensible client-view type
* table, the `ProjectionDefinition` state-driven computation unit contract,
* and the `ctx.sessionProjections` registry that DRIVES every registered unit
* forward eagerly over committed session events. Domain host plugins
* contribute pure folds and optional client views; the framework owns the
* subscription, the per-session watermark cache, and change notification;
* carriers consume the snapshot read face and the change feed. Neither side
* knows the other
* (capability-seam three-way split). Design authority: the session-projection
* RFC (.agents/notes/proposed/architecture/2026-07-27-session-projection-and-command-log.md).
*
* Whole-value event rule (load-bearing): a state-carrying log event MUST
* carry the complete post-change state, never a bare delta — it keeps every
* unit's transition trivially cheap and every served value self-describing.
*
* @module @deepseek-ai/dsh-session-projection
*/
/**
* Narrow one key selection to the set a read loop consults. A caller that
* already holds a set (such as `summaryKeys()`) is served without a copy; only
* an explicit list allocates.
* @param keys - the caller's selection, or `undefined` for every key.
* @returns the selection as a set, or `undefined` when no selection was given.
*/
function selectedKeys(keys) {
	if (keys === void 0) return void 0;
	return keys instanceof Set ? keys : new Set(keys);
}
/** Convert a log offset to the inclusive cursor immediately before it. */
function cursorBefore(offset) {
	return offset === 0 ? -1 : SessionSeq(offset - 1);
}
/**
* `ctx.sessionProjections`: the projection unit table and its drive. The
* service subscribes to `session/event` once; every committed event passes
* every registered unit's `apply` (eager drive). A changed state reference
* computes the next client view; the change feed is notified only when its
* raw result changes by `Object.is`.
* Cells build lazily — a unit registered after events flowed, or a session
* older than the registry, folds `init` over the in-memory log on first
* touch (event or read). Consumers declare `sessionProjections` as a required
* injection, await registration during activation, and retain its ready handle.
* Registrants sharing a key share one unit and are counted. The last release
* removes the unit from live drives, checkpoints, and client snapshots; retained
* handles still fold new events on demand using the original unit.
*/
var SessionProjectionRegistry = class extends Service {
	registrations = /* @__PURE__ */ new Map();
	/** Stable summary key set; dropped whenever the key table changes. */
	summaryKeySet;
	listeners = /* @__PURE__ */ new Set();
	/** Keys whose deprecated registry-level read has already been reported. */
	deprecatedStateOfKeys = /* @__PURE__ */ new Set();
	/**
	* Create and install the registry as `ctx.sessionProjections`.
	* @param ctx - Cordis context that owns the service.
	*/
	constructor(ctx) {
		super(ctx, "sessionProjections");
		ctx.on("session/created", (session) => {
			if (session.seq !== 0) return;
			for (const registration of this.registrations.values()) {
				if (registration.cells.has(session)) continue;
				registration.cells.set(session, {
					state: registration.def.init(session.header, session.inheritedEventCount),
					observedSeq: -1,
					views: [void 0, void 0]
				});
			}
		});
		ctx.on("session/event", (session, event) => {
			this.drive(session, event);
		});
	}
	/** Legacy runtime behavior: [plugin compatibility](../README.md#deprecated-plugin-compatibility). */
	register(definition) {
		const owner = this.ctx;
		let dispose = () => Promise.resolve();
		const ready = this.acquire(definition, (release) => {
			dispose = release;
		});
		let observed = false;
		ready.catch((error) => {
			setImmediate(() => {
				if (observed) return;
				if (owner.fiber.state !== 1 && owner.fiber.state !== 2) return;
				owner.logger.error(error);
			});
		});
		return Object.assign(dispose, {
			then(onFulfilled, onRejected) {
				observed = true;
				return ready.then(onFulfilled, onRejected);
			},
			catch(onRejected) {
				observed = true;
				return ready.catch(onRejected);
			},
			finally(onFinally) {
				observed = true;
				return ready.finally(onFinally);
			},
			[Symbol.toStringTag]: "Promise"
		});
	}
	/** Install one unit; `onEffect` receives its release before the asynchronous handoff. */
	async acquire(definition, onEffect) {
		const wire = definition.wire;
		const erased = {
			key: definition.key,
			stateSchema: definition.stateSchema,
			init: (header, inheritedEventCount) => definition.init(header, inheritedEventCount),
			apply: (state, event) => definition.apply(state, event),
			wire: wire === void 0 ? void 0 : {
				viewSchema: wire.viewSchema,
				view: (state) => wire.view(state),
				summary: wire.summary !== false
			},
			stateVersion: definition.stateVersion
		};
		if (!Number.isSafeInteger(definition.stateVersion) || definition.stateVersion < 0) throw new Error(`session projection ${JSON.stringify(definition.key)} stateVersion must be a non-negative integer, got ${String(definition.stateVersion)}`);
		let registration;
		const dispose = this.ctx.effect(() => {
			const key = erased.key;
			const existing = this.registrations.get(key);
			if (existing === void 0) {
				registration = {
					def: erased,
					cells: /* @__PURE__ */ new WeakMap(),
					refs: 1
				};
				this.registrations.set(key, registration);
				this.summaryKeySet = void 0;
			} else {
				if (existing.def.stateVersion !== erased.stateVersion) throw new Error(`session projection key ${JSON.stringify(key)} is already registered at stateVersion ${String(existing.def.stateVersion)}; refusing to share it with stateVersion ${String(erased.stateVersion)}`);
				if (existing.def.wire?.summary !== erased.wire?.summary) throw new Error(`session projection key ${JSON.stringify(key)} is already registered with summary=${String(existing.def.wire?.summary)}; refusing to share it with summary=${String(erased.wire?.summary)}`);
				existing.refs += 1;
				registration = existing;
			}
			return () => {
				registration.refs -= 1;
				if (registration.refs === 0) {
					this.registrations.delete(key);
					this.summaryKeySet = void 0;
				}
			};
		}, "sessionProjections.register()");
		onEffect(dispose);
		await Promise.resolve();
		this.ctx.fiber.assertActive();
		return {
			async dispose() {
				await dispose();
			},
			stateOf: (session) => {
				return this.cellFor(registration, session).state;
			}
		};
	}
	/**
	* Read a currently registered unit after materializing every registered
	* unit at the Session cursor. Unrelated wire views are not produced.
	* The returned state is live; do not mutate it. A released key has no value.
	* The first read of each key logs one deprecation warning per registry.
	* @param session - Session whose committed events are folded.
	* @param key - key of the registered projection.
	* @returns the current state, or `undefined` when the unit is not registered.
	* @deprecated Use an awaited registration's `handle.stateOf(session)` or the owning domain service.
	*/
	stateOf(session, key) {
		if (!this.deprecatedStateOfKeys.has(key)) {
			this.deprecatedStateOfKeys.add(key);
			this.ctx.logger.warn(`sessionProjections.stateOf(session, ${JSON.stringify(key)}) is deprecated; read handle.stateOf(session) from an awaited registration, or use the owning domain service`);
		}
		const registration = this.registrations.get(key);
		if (registration === void 0) return void 0;
		this.materializeCells(session);
		return this.cellFor(registration, session).state;
	}
	/**
	* Subscribe to the change feed. The registration is an effect on the
	* calling context's fiber.
	* @param listener - called once per client-visible unit whose raw view changed by `Object.is`, per committed event.
	* @returns the exact disposer that unsubscribes.
	*/
	onChanged(listener) {
		const dispose = this.ctx.effect(() => {
			this.listeners.add(listener);
			return () => {
				this.listeners.delete(listener);
			};
		}, "sessionProjections.onChanged()");
		return () => void dispose();
	}
	/**
	* One consistent cut over every registered client-visible unit for one session, read from
	* the watermark cache (missing cells fold lazily over the in-memory log).
	* Fully synchronous — every value and `asOfSeq` reflect the same log
	* position. Each value passes its unit's `viewSchema` before leaving.
	* @param session - the session whose projection values are read.
	* @param keys - optional client-visible outputs; state materialization remains complete.
	* @returns the snapshot; `values` is empty when no selected client-visible unit is registered.
	*/
	snapshot(session, keys) {
		const values = {};
		const selected = selectedKeys(keys);
		this.materializeCells(session);
		for (const registration of this.registrations.values()) {
			if (registration.def.wire === void 0) continue;
			if (selected !== void 0 && !selected.has(registration.def.key)) continue;
			const cell = this.cellFor(registration, session);
			values[registration.def.key] = this.viewCell(registration, cell);
		}
		return {
			asOfSeq: cursorBefore(session.seq),
			values
		};
	}
	/**
	* Read only already-materialized client-visible cells without folding history.
	* Values may trail the live Session and are therefore hints, not a complete
	* baseline. Missing cells are omitted.
	* @param session - attached Session whose cached cells are inspected.
	* @param keys - optional wire keys to view.
	* @returns the lowest common cached cut, or `undefined` when no wire cell exists.
	*/
	cachedSnapshot(session, keys) {
		const values = {};
		let asOfSeq;
		const selected = selectedKeys(keys);
		for (const registration of this.registrations.values()) {
			if (registration.def.wire === void 0) continue;
			if (selected !== void 0 && !selected.has(registration.def.key)) continue;
			const cell = registration.cells.get(session);
			if (cell === void 0) continue;
			values[registration.def.key] = this.viewCell(registration, cell);
			if (asOfSeq === void 0 || cell.observedSeq < asOfSeq) asOfSeq = cell.observedSeq;
		}
		return asOfSeq === void 0 ? void 0 : {
			asOfSeq,
			values
		};
	}
	/**
	* The keys a Session summary carries: every registered client-visible key
	* whose unit does not declare `summary: false`. The returned set is stable —
	* the same instance on every call — until a registration or its disposal
	* changes the key table, so a consumer may hold it across rows. Callers pass
	* it to a key-taking read face such as `cachedSnapshot(session, summaryKeys())`
	* or `viewCheckpoint(rows, summaryKeys())`; those faces use the set as-is.
	* @returns the current summary key set; do not mutate it.
	*/
	summaryKeys() {
		this.summaryKeySet ??= this.deriveSummaryKeys();
		return this.summaryKeySet;
	}
	/** Rebuild the summary key set from the current registrations. */
	deriveSummaryKeys() {
		const keys = /* @__PURE__ */ new Set();
		for (const registration of this.registrations.values()) {
			if (registration.def.wire === void 0 || !registration.def.wire.summary) continue;
			keys.add(registration.def.key);
		}
		return keys;
	}
	/**
	* State-level checkpoint of every persisted unit for one session, read
	* from the watermark cache (missing cells fold lazily over the in-memory
	* log). This is the write side of the persisted projection cache: the
	* returned rows are the `(key → {ver, seq, val})` part of the durable
	* `(sessionId, key, ver, seq, val)`
	* rows. Every `val` is a DETACHED structured clone — never the live
	* cell reference: the watermark cache is this registry's authoritative
	* mutable state, and a caller reaching the live reference could corrupt
	* every subsequent snapshot and frame through it (plain JSON by the unit
	* contract, so the clone is total).
	* @param session - the session whose unit states are checkpointed.
	* @returns one row per registered key.
	*/
	checkpoint(session) {
		const rows = {};
		for (const registration of this.registrations.values()) {
			const cell = this.cellFor(registration, session);
			rows[registration.def.key] = {
				ver: registration.def.stateVersion,
				seq: cell.observedSeq,
				val: structuredClone(cell.state)
			};
		}
		return rows;
	}
	/**
	* The stored seq a {@link restore} tail read over `checkpoint` must start
	* at: one event BELOW the lowest usable watermark (a row is usable when
	* its `ver` matches the live unit's `stateVersion`; an absent or mismatched row
	* pulls the floor to `0` — that key must refold the full log). The
	* one-below anchor is load-bearing: the tail then proves how far the
	* stored log still extends, so {@link restore} can detect a log that
	* shrank below a row's watermark (crash-repair truncation) instead of
	* serving the stale row as current — an empty tail read from the anchor
	* yields an end below every watermark and the restore rejects for a full
	* re-read.
	* @param checkpoint - persisted rows for one session (possibly stale or empty).
	* @returns the offset for the stored-log suffix read (`SessionHandle.read`),
	*   or `undefined` when no unit is registered (no read needed —
	*   {@link restore} would serve empty values regardless).
	*/
	restoreFloor(checkpoint) {
		let floor;
		for (const registration of this.registrations.values()) {
			const row = checkpoint[registration.def.key];
			const need = row !== void 0 && row.ver === registration.def.stateVersion ? Math.max(row.seq + 1, 0) : 0;
			floor = floor === void 0 ? need : Math.min(floor, need);
		}
		return floor === void 0 ? void 0 : SessionLogOffset(Math.max(floor - 1, 0));
	}
	/**
	* View a checkpoint's rows without any log read: for every registered
	* client-visible unit whose row's `ver` matches, serve the schema-validated
	* `view` of the schema-validated stored state; mismatched, malformed, or absent rows leave their key
	* absent (a cold or listing consumer treats it as not-yet-available and a
	* fuller read path refolds it). The zero-I/O rung of the read ladder —
	* values are as stale as their rows, never wrong.
	* @param checkpoint - persisted rows for one session (possibly stale or empty).
	* @param keys - optional wire keys to view.
	* @returns whole values per key with a usable row; empty when none.
	*/
	viewCheckpoint(checkpoint, keys) {
		const values = {};
		const selected = selectedKeys(keys);
		for (const registration of this.registrations.values()) {
			const def = registration.def;
			if (def.wire === void 0) continue;
			if (selected !== void 0 && !selected.has(def.key)) continue;
			const row = checkpoint[def.key];
			if (row === void 0 || row.ver !== def.stateVersion) continue;
			let state;
			try {
				state = def.stateSchema.parse(row.val);
			} catch {
				continue;
			}
			values[def.key] = def.wire.viewSchema.parse(def.wire.view(state));
		}
		return values;
	}
	/**
	* Cold read: fold every persisted unit over a stored log suffix, seeding
	* each from its checkpoint row when usable — the one read recipe (cached
	* state + forward tail replay + `view`) applied without a live `Session`.
	* Call with the stored events at or past `restoreFloor(checkpoint)` (a
	* `SessionHandle.read` slice) and that same floor as
	* `baseSeq`; the floor's one-below anchor makes the supplied end honest,
	* so a shrunk log is detected here. A row is usable iff its
	* `ver` matches the live unit's `stateVersion`, it does not predate `baseSeq`
	* (`seq >= baseSeq - 1`), and it does not claim events past the
	* supplied end (`seq <= endSeq`); an unusable row is discarded
	* and its key refolds from `init` — which is only sound over the full
	* log, so a discarded row with `baseSeq > 0` throws (the caller re-reads
	* from seq 0, e.g. after a crash-repair truncation shrank the log below
	* a row's watermark).
	* @param checkpoint - persisted rows for one session (possibly stale or empty).
	* @param events - the stored events with `seq >= baseSeq`, in seq order.
	* @param baseSeq - the seq `events` starts at (its first event's seq when non-empty).
	* @param header - immutable metadata for the Session being restored.
	* @param inheritedEventCount - exact fork-inherited prefix length supplied to unit initialization.
	* @returns the snapshot cut at the supplied log end (`asOfSeq` is the last
	*   supplied event's seq, `baseSeq - 1` for an empty tail) plus the
	*   refreshed checkpoint rows at that cut, ready for a durable write-back.
	*/
	restore(checkpoint, events, baseSeq, header, inheritedEventCount) {
		const endSeq = events.at(-1)?.seq ?? cursorBefore(baseSeq);
		const beforeBase = cursorBefore(baseSeq);
		const values = {};
		const refreshed = {};
		for (const registration of this.registrations.values()) {
			const def = registration.def;
			const row = checkpoint[def.key];
			const usable = row !== void 0 && row.ver === def.stateVersion && row.seq >= beforeBase && row.seq <= endSeq;
			if (!usable && baseSeq > 0) throw new Error(`session projection ${JSON.stringify(def.key)} cannot restore from seq ${baseSeq}: its checkpoint row is missing, version-mismatched, or beyond the supplied log end; re-read from seq 0`);
			let state = usable ? def.stateSchema.parse(row.val) : def.init(header, inheritedEventCount);
			const startIndex = (usable ? row.seq : beforeBase) - baseSeq + 1;
			for (let index = startIndex; index < events.length; index++) {
				const event = events[index];
				const expectedSeq = SessionSeq(baseSeq + index);
				if (event === void 0 || event.seq !== expectedSeq) throw new Error(`session projection ${JSON.stringify(def.key)} cannot restore across missing seq ${String(expectedSeq)}`);
				state = def.apply(state, event);
			}
			if (def.wire !== void 0) values[def.key] = def.wire.viewSchema.parse(def.wire.view(state));
			refreshed[def.key] = {
				ver: def.stateVersion,
				seq: endSeq,
				val: state
			};
		}
		return {
			snapshot: {
				asOfSeq: endSeq,
				values
			},
			checkpoint: refreshed
		};
	}
	/**
	* Restore an exact cut and install its states on the supplied prepared Session.
	* A later publication reuses these cells; ordinary live reads and event drive
	* advance any constructor-owned suffix exactly once.
	* @param session - exact prepared Session that owns the restored log prefix.
	* @param checkpoint - persisted rows for this Session lifecycle.
	* @param events - exact events at the observation cut.
	* @param baseSeq - first supplied event sequence.
	* @returns all projection values at the supplied cut.
	*/
	hydrate(session, checkpoint, events, baseSeq) {
		const endSeq = events.at(-1)?.seq ?? cursorBefore(baseSeq);
		let complete = true;
		for (const registration of this.registrations.values()) if (registration.cells.get(session)?.observedSeq !== endSeq) {
			complete = false;
			break;
		}
		if (complete) {
			const values = {};
			for (const registration of this.registrations.values()) {
				if (registration.def.wire === void 0) continue;
				const current = registration.cells.get(session);
				values[registration.def.key] = this.viewCell(registration, current);
			}
			return {
				asOfSeq: endSeq,
				values
			};
		}
		const restored = this.restore(checkpoint, events, baseSeq, session.header, session.inheritedEventCount);
		for (const registration of this.registrations.values()) {
			const row = restored.checkpoint[registration.def.key];
			if (row === void 0) continue;
			const current = registration.cells.get(session);
			if (current !== void 0 && current.observedSeq > row.seq) continue;
			registration.cells.set(session, {
				state: row.val,
				observedSeq: row.seq,
				views: [void 0, void 0]
			});
		}
		return restored.snapshot;
	}
	/** Materialize every registered unit cell at the Session's current cursor. */
	materializeCells(session) {
		for (const registration of this.registrations.values()) this.cellFor(registration, session);
	}
	/** Fold one unit from init over `events`, producing a cell watermarked at the last folded event. */
	buildCell(def, header, inheritedEventCount, events) {
		let state = def.init(header, inheritedEventCount);
		for (const event of events) state = def.apply(state, event);
		return {
			state,
			observedSeq: events.at(-1)?.seq ?? -1,
			views: [void 0, void 0]
		};
	}
	/** Read (or lazily build, folding the full in-memory log) one unit's cell. */
	cellFor(registration, session) {
		let cell = registration.cells.get(session);
		if (cell === void 0) {
			cell = this.buildCell(registration.def, session.header, session.inheritedEventCount, session.snapshotEvents());
			registration.cells.set(session, cell);
		} else this.advanceCell(registration.def, cell, session, cursorBefore(session.seq));
		return cell;
	}
	/** Advance one existing cell through a contiguous Session prefix. */
	advanceCell(def, cell, session, throughSeq) {
		if (cell.observedSeq >= throughSeq) return;
		for (let seq = cell.observedSeq + 1; seq <= throughSeq; seq++) {
			const event = session.eventAt(SessionSeq(seq));
			if (event === void 0 || event.seq !== seq) throw new Error(`session projection ${JSON.stringify(def.key)} cannot advance across missing seq ${String(seq)}`);
			const next = def.apply(cell.state, event);
			if (!Object.is(next, cell.state)) {
				cell.views[0] = cell.views[1];
				cell.views[1] = void 0;
			}
			cell.state = next;
			cell.observedSeq = SessionSeq(seq);
		}
	}
	/** Eager drive: pass one committed event through every unit; notify on changed raw view references. */
	drive(session, event) {
		for (const registration of this.registrations.values()) {
			let cell = registration.cells.get(session);
			if (cell !== void 0 && cell.observedSeq >= event.seq) continue;
			if (cell === void 0) {
				cell = this.buildCell(registration.def, session.header, session.inheritedEventCount, session.snapshotEvents(SessionLogOffset(0), SessionLogOffset(event.seq)));
				registration.cells.set(session, cell);
			} else this.advanceCell(registration.def, cell, session, event.seq === 0 ? -1 : SessionSeq(event.seq - 1));
			const previousState = cell.state;
			const next = registration.def.apply(previousState, event);
			const changed = !Object.is(next, previousState);
			cell.state = next;
			cell.observedSeq = event.seq;
			const wire = registration.def.wire;
			if (changed && wire !== void 0) {
				const views = cell.views;
				views[0] = views[1];
				if (this.listeners.size > 0) {
					views[1] = wire.view(next);
					if (!Object.is(views[0], views[1])) {
						const value = wire.viewSchema.parse(views[1]);
						for (const listener of this.listeners) listener(session, registration.def.key, value, event.seq);
					}
				} else views[1] = void 0;
			}
		}
	}
	/** Return one schema-validated wire value. */
	viewCell(registration, cell) {
		const wire = registration.def.wire;
		if (wire === void 0) throw new Error(`session projection ${JSON.stringify(registration.def.key)} has no wire view`);
		return wire.viewSchema.parse(wire.view(cell.state));
	}
};
//#endregion
export { SessionProjectionRegistry, SessionProjectionRegistry as default };
