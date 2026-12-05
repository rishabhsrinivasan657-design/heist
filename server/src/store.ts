import { MongoClient, type Db } from "mongodb";
import type { DecisionRecord, Lesson, LessonEvent, ResolvedItem, RoundSummary } from "../../shared/types";

// Persistence mirror. The engine keeps GameState in memory (source of truth);
// with MONGODB_URI set, every change is written through to Atlas.
// Append-only (insert, never update/delete during a game): items (item + first decision), decisions (DecisionRecord,
// incl. human corrections), lessons (one doc per lesson change). rounds = per-round scoreboard (upserted).
// All Mongo calls are best-effort: a failure logs and never breaks the demo.

export interface Store {
  kind: "mongo" | "memory";
  saveItem(r: ResolvedItem): void;
  appendDecision(r: DecisionRecord): void;
  appendLessonEvent(e: LessonEvent, lesson: Lesson): void;
  saveRound(s: RoundSummary): void;
  clear(): Promise<void>;
}

const memory: Store = { kind: "memory", saveItem() {}, appendDecision() {}, appendLessonEvent() {}, saveRound() {}, async clear() {} };

const warn = (e: unknown) => console.warn("[mongo]", (e as Error).message);

export async function createStore(): Promise<Store> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.log("[store] no MONGODB_URI: in-memory mode");
    return memory;
  }
  try {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    await client.connect();
    const db: Db = client.db(process.env.MONGODB_DB || "heist");
    await db.command({ ping: 1 });
    console.log("[store] connected to MongoDB");
    const up = (col: string, id: string, doc: object) =>
      db.collection(col).replaceOne({ _id: id as any }, { ...doc, updatedAt: new Date() }, { upsert: true }).catch(warn);
    const ins = (col: string, id: string, doc: object) =>
      db.collection(col).insertOne({ ...doc, _id: id as any, insertedAt: new Date() }).catch(warn);
    return {
      kind: "mongo",
      saveItem: (r) => void ins("items", r.item.id, { item: r.item, decision: r.decision, outcome: r.outcome }),
      appendDecision: (r) => void ins("decisions", r.id, r),
      appendLessonEvent: (e, l) => void ins("lessons", e.id, { ...e, lesson: { ...l } }),
      saveRound: (s) => void up("rounds", `round-${s.round}`, s),
      async clear() {
        await Promise.all(["items", "decisions", "lessons", "rounds"].map((c) => db.collection(c).deleteMany({}).catch(warn)));
      },
    };
  } catch (e) {
    console.warn("[store] MongoDB unavailable, in-memory mode:", (e as Error).message);
    return memory;
  }
}
