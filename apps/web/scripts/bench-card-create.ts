/**
 * Benchmark Anki card enrichment stages (dict / audio / full payload).
 * Usage: cd apps/web && npx tsx --env-file=.env scripts/bench-card-create.ts
 */
import {
  createCardPayload,
  type CardPayloadTimings,
} from "../src/lib/anki/create-payload";
import type { DictionarySource } from "../src/lib/dictionary-source";

type BenchRow = {
  lemma: string;
  source: DictionarySource;
  mediaCount: number;
  mediaBytes: number;
  translationLen: number;
  timings: CardPayloadTimings;
  wall_ms: number;
};

const CASES: Array<{
  lemma: string;
  context: string;
  source: DictionarySource;
}> = [
  {
    lemma: "whimsical",
    context: "She had a whimsical sense of humor.",
    source: "freedictionary",
  },
  {
    lemma: "dreadful",
    context: "That was a dreadful mistake.",
    source: "freedictionary",
  },
  {
    lemma: "soothe",
    context: "The music helped soothe her nerves.",
    source: "cambridge",
  },
  {
    lemma: "grumble",
    context: "Workers began to grumble about the pay.",
    source: "freedictionary",
  },
  {
    lemma: "faintly",
    context: "I could faintly hear the music.",
    source: "cambridge",
  },
];

async function main() {
  const rows: BenchRow[] = [];
  for (const c of CASES) {
    const t0 = performance.now();
    const result = await createCardPayload({
      lemma: c.lemma,
      context: c.context,
      deck: "English::Cloud",
      dictionarySource: c.source,
    });
    const wall_ms = Math.round(performance.now() - t0);
    if (!result.ok) {
      console.log({ lemma: c.lemma, error: result.error, wall_ms });
      continue;
    }
    const row = {
      lemma: c.lemma,
      source: c.source,
      mediaCount: result.data.media.length,
      mediaBytes: result.data.media.reduce(
        (n, m) => n + Buffer.byteLength(m.data, "base64"),
        0,
      ),
      translationLen: result.data.translation.length,
      timings: result.timings,
      wall_ms,
    };
    rows.push(row);
    console.log(JSON.stringify(row, null, 2));
  }

  const avg = (key: keyof (typeof rows)[0]["timings"]) => {
    const vals = rows.map((r) => r.timings[key]);
    return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  };

  console.log("\n=== averages ===");
  console.log({
    n: rows.length,
    dict_ms: avg("dict_ms"),
    enrich_ms: avg("enrich_ms"),
    audio_download_ms: avg("audio_download_ms"),
    total_ms: avg("total_ms"),
    wall_ms: Math.round(
      rows.reduce((a, r) => a + r.wall_ms, 0) / Math.max(rows.length, 1),
    ),
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
