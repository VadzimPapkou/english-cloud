"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { useAnkiBridge } from "@/components/anki-bridge-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ankiDeck,
  defaultAnkiDeck,
  setAnkiDeck,
} from "@/lib/anki/connect";
import { ensureAnkiModel } from "@/lib/anki/model";

function buildAnkiConnectConfig(origin: string) {
  const origins = ["http://localhost"];
  if (origin && !origins.includes(origin)) origins.push(origin);
  return `{
    "apiKey": null,
    "apiLogPath": null,
    "ignoreOriginList": [],
    "webBindAddress": "127.0.0.1",
    "webBindPort": 8765,
    "webCorsOriginList": [
${origins.map((o) => `        "${o}"`).join(",\n")}
    ]
}`;
}

export function AnkiConnectTab() {
  const { online, version, error, queueCount, flushing, ping, flush } =
    useAnkiBridge();
  const [copied, setCopied] = useState(false);
  const [siteOrigin, setSiteOrigin] = useState("http://localhost:3000");
  const [deck, setDeck] = useState(defaultAnkiDeck());

  useEffect(() => {
    setSiteOrigin(window.location.origin);
    setDeck(ankiDeck());
  }, []);

  const configJson = useMemo(
    () => buildAnkiConnectConfig(siteOrigin),
    [siteOrigin],
  );

  async function saveDeck() {
    const next = setAnkiDeck(deck);
    setDeck(next);
    if (online) {
      const ensured = await ensureAnkiModel(next);
      if (!ensured.ok) {
        toast.error(ensured.error || "failed to create deck in Anki");
        return;
      }
    }
    toast.success(`Deck set to ${next}`);
  }

  async function copyConfig() {
    try {
      await navigator.clipboard.writeText(configJson);
      setCopied(true);
      toast.success("Config copied");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Copy failed");
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="mx-auto w-full max-w-3xl rounded-xl bg-secondary/50 p-5 sm:p-6">
        <h2 className="text-xl font-medium tracking-tight">AnkiConnect</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Cards go to your local Anki. If Anki is closed, they wait in Profile
          until it is open again.
        </p>

        <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <div className="text-muted-foreground">Status</div>
            <div>
              {online == null
                ? "checking…"
                : online
                  ? `online · v${version ?? "?"}`
                  : error || "offline"}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground">Queued</div>
            <div>{queueCount}</div>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-1.5">
          <Label htmlFor="anki-deck">Deck</Label>
          <div className="flex gap-2">
            <Input
              id="anki-deck"
              value={deck}
              onChange={(e) => setDeck(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void saveDeck();
                }
              }}
              placeholder={defaultAnkiDeck()}
              className="font-mono text-sm"
              autoComplete="off"
            />
            <Button
              type="button"
              variant="outline"
              className="shrink-0 rounded-full px-4"
              onClick={() => void saveDeck()}
            >
              Save
            </Button>
          </div>
        </div>

        <ol className="mt-5 list-decimal space-y-2.5 pl-5 text-sm leading-snug">
          <li>
            Install add-on{" "}
            <code className="font-mono">2055492159</code> (AnkiConnect), restart
            Anki.
          </li>
          <li>
            Tools → Add-ons → AnkiConnect → Config — paste this and restart Anki:
          </li>
        </ol>

        <div className="mt-3 overflow-hidden rounded-lg bg-background/70">
          <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-1.5">
            <span className="text-xs text-muted-foreground">AnkiConnect config</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 shrink-0"
              aria-label="Copy config"
              onClick={() => void copyConfig()}
            >
              {copied ? (
                <CheckIcon className="size-3.5" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
            </Button>
          </div>
          <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
            {configJson}
          </pre>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            type="button"
            className="rounded-full px-5"
            onClick={() => void flush()}
            disabled={flushing || queueCount === 0 || online === false}
          >
            {flushing ? "Syncing…" : "Flush queue"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="rounded-full px-5"
            onClick={() => void ping()}
          >
            Ping
          </Button>
        </div>
      </div>
    </section>
  );
}
