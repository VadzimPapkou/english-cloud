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
import {
  DEFAULT_DICTIONARY_SOURCE,
  dictionarySourceLabel,
  isDictionarySource,
  type DictionarySource,
} from "@/lib/dictionary-source";
import { cn } from "@/lib/utils";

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

type SettingsResponse = {
  ok?: boolean;
  error?: string;
  deck?: string;
  dictionarySource?: string;
};

export function AnkiConnectTab() {
  const { online, version, error, queueCount, flushing, ping, flush } =
    useAnkiBridge();
  const [copied, setCopied] = useState(false);
  const [siteOrigin, setSiteOrigin] = useState("http://localhost:3000");
  const [deck, setDeck] = useState(defaultAnkiDeck());
  const [dictionarySource, setDictionarySource] = useState<DictionarySource>(
    DEFAULT_DICTIONARY_SOURCE,
  );
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSiteOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/anki/settings");
        const data = (await res.json()) as SettingsResponse;
        if (cancelled) return;
        if (!res.ok || !data?.ok) {
          setDeck(ankiDeck());
          return;
        }
        const nextDeck = (data.deck || "").trim() || defaultAnkiDeck();
        setAnkiDeck(nextDeck);
        setDeck(nextDeck);
        if (isDictionarySource(data.dictionarySource)) {
          setDictionarySource(data.dictionarySource);
        }
      } catch {
        if (!cancelled) setDeck(ankiDeck());
      } finally {
        if (!cancelled) setLoadingSettings(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const configJson = useMemo(
    () => buildAnkiConnectConfig(siteOrigin),
    [siteOrigin],
  );

  async function saveSettings(patch: {
    deck?: string;
    dictionarySource?: DictionarySource;
  }) {
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/anki/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as SettingsResponse;
      if (!res.ok || !data?.ok) {
        toast.error(data?.error || "failed to save Anki settings");
        return;
      }
      const nextDeck = (data.deck || "").trim() || defaultAnkiDeck();
      setAnkiDeck(nextDeck);
      setDeck(nextDeck);
      if (isDictionarySource(data.dictionarySource)) {
        setDictionarySource(data.dictionarySource);
      }
      if (patch.deck !== undefined && online) {
        const ensured = await ensureAnkiModel(nextDeck);
        if (!ensured.ok) {
          toast.error(ensured.error || "failed to create deck in Anki");
          return;
        }
      }
      if (patch.dictionarySource !== undefined) {
        toast.success(
          `Card template: ${dictionarySourceLabel(patch.dictionarySource)}`,
        );
      } else {
        toast.success(`Deck set to ${nextDeck}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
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
                  void saveSettings({ deck });
                }
              }}
              placeholder={defaultAnkiDeck()}
              className="font-mono text-sm"
              autoComplete="off"
              disabled={loadingSettings || saving}
            />
            <Button
              type="button"
              variant="outline"
              className="shrink-0 rounded-full px-4"
              onClick={() => void saveSettings({ deck })}
              disabled={loadingSettings || saving}
            >
              Save
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Stored in your account (synced across devices).
          </p>
        </div>

        <div className="mt-5 flex flex-col gap-1.5">
          <Label>Card dictionary</Label>
          <p className="text-xs text-muted-foreground">
            Template source for Create card. Lookup in the word menu always uses
            FreeDictionary (cached).
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            {(
              [
                "freedictionary",
                "cambridge",
              ] as const satisfies readonly DictionarySource[]
            ).map((source) => {
              const selected = dictionarySource === source;
              return (
                <button
                  key={source}
                  type="button"
                  disabled={loadingSettings || saving}
                  onClick={() => {
                    if (selected) return;
                    setDictionarySource(source);
                    void saveSettings({ dictionarySource: source });
                  }}
                  className={cn(
                    "rounded-full px-3.5 py-1.5 text-sm transition-colors",
                    "ring-1 ring-border/60 hover:bg-background/70",
                    "disabled:pointer-events-none disabled:opacity-50",
                    selected
                      ? "bg-background text-foreground ring-foreground/25"
                      : "text-muted-foreground",
                  )}
                >
                  {dictionarySourceLabel(source)}
                </button>
              );
            })}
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
