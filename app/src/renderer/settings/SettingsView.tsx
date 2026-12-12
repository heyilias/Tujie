// Settings: the AI model (TuJie's default, the user's own API key, or a local model), the voice
// and the language. Model changes take effect only with Save (after an optional connection
// test); the voice and the language save at once, as the pill's buttons do.
import { useEffect, useState } from "react";
import type { ModelCheckResult, ModelMode, ModelSettings, Settings, UiLanguage } from "@shared/ipc/channels";
import { LOCAL_SERVERS, PROVIDERS, providerById } from "@shared/providers";
import { t } from "../i18n";
import { Button, Card, Field, Input, Segmented, Select, Toggle, ui } from "./ui";

export function SettingsView(props: { settings: Settings; language: UiLanguage; onSettings: (s: Settings) => void }) {
  const { settings, language: lang } = props;
  const bridge = window.tujieSettings;
  const [model, setModel] = useState<ModelSettings>(settings.model);
  const [key, setKey] = useState("");
  const [check, setCheck] = useState<ModelCheckResult | "testing" | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  // Follow saves made elsewhere (another window) when there is nothing unsaved here.
  const dirty = JSON.stringify(model) !== JSON.stringify(settings.model) || key.trim() !== "";
  useEffect(() => {
    if (!dirty) setModel(settings.model);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.model]);

  const change = (patch: Partial<ModelSettings>) => {
    setModel((m) => ({ ...m, ...patch }));
    setCheck(null);
    setJustSaved(false);
  };
  const chooseProvider = (id: string) => {
    const p = providerById(id);
    change({ provider: id, baseUrl: p.baseUrl || model.baseUrl, textModel: p.textModel, visionModel: p.visionModel });
  };

  const test = async () => {
    setCheck("testing");
    setCheck(await bridge.checkModel({ model, apiKey: key || undefined }));
  };
  const save = async () => {
    let next = await bridge.setSettings({ model });
    if (key.trim()) next = await bridge.setApiKey(key.trim());
    setKey("");
    props.onSettings(next);
    setJustSaved(true);
  };

  const provider = providerById(model.provider);
  const set = async (patch: Partial<Omit<Settings, "apiKey">>) => props.onSettings(await bridge.setSettings(patch));
  const keyMissing = model.mode === "cloud" && !settings.apiKey.set && !key.trim();

  return (
    <div style={{ maxWidth: 720 }}>
      <Card title={t(lang, "setModel")} hint={t(lang, "setModelHint")}>
        <Segmented<ModelMode>
          value={model.mode}
          onChange={(mode) => change({ mode })}
          options={[
            { value: "default", label: t(lang, "modeDefault") },
            { value: "cloud", label: t(lang, "modeCloud") },
            { value: "local", label: t(lang, "modeLocal") },
          ]}
        />
        {model.mode === "default" ? <p style={hintText}>{t(lang, "modeDefaultHint")}</p> : null}

        {model.mode === "cloud" ? (
          <>
            <Field label={t(lang, "setProvider")}>
              <Select
                value={model.provider}
                onChange={chooseProvider}
                options={PROVIDERS.map((p) => ({ value: p.id, label: p.name }))}
              />
            </Field>
            <Field label={t(lang, "setAddress")}>
              <Input
                mono
                value={model.baseUrl}
                onChange={(baseUrl) => change({ baseUrl })}
                placeholder="https://…/v1"
              />
            </Field>
            <Field
              label={t(lang, "setApiKey")}
              hint={
                settings.apiKey.set ? (
                  <span>
                    {t(lang, "setApiKeySaved", { hint: settings.apiKey.hint })} ·{" "}
                    <a
                      href="#"
                      style={link}
                      onClick={(e) => (e.preventDefault(), void bridge.setApiKey(null).then(props.onSettings))}
                    >
                      {t(lang, "setRemoveKey")}
                    </a>
                  </span>
                ) : provider.keyUrl ? (
                  <span>
                    {t(lang, "setGetKey")}: {provider.keyUrl}
                  </span>
                ) : undefined
              }
            >
              <Input
                type="password"
                mono
                value={key}
                onChange={(value) => (setKey(value), setCheck(null), setJustSaved(false))}
                placeholder={settings.apiKey.set ? `••••••••${settings.apiKey.hint}` : t(lang, "setApiKeyNew")}
              />
            </Field>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <Field label={t(lang, "setTextModel")}>
                <Input mono value={model.textModel} onChange={(textModel) => change({ textModel })} />
              </Field>
              <Field label={t(lang, "setVisionModel")}>
                <Input mono value={model.visionModel} onChange={(visionModel) => change({ visionModel })} />
              </Field>
            </div>
            <p style={hintText}>{t(lang, "setVisionHint")}</p>
          </>
        ) : null}

        {model.mode === "local" ? (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 14 }}>
              <Field label={t(lang, "setLocalServer")}>
                <Select
                  value={LOCAL_SERVERS.find((s) => s.baseUrl === model.localUrl)?.id ?? "ollama"}
                  onChange={(id) => {
                    const server = LOCAL_SERVERS.find((s) => s.id === id)!;
                    change({ localUrl: server.baseUrl, localModel: model.localModel || server.example });
                  }}
                  options={LOCAL_SERVERS.map((s) => ({ value: s.id, label: s.name }))}
                />
              </Field>
              <Field label={t(lang, "setAddress")}>
                <Input mono value={model.localUrl} onChange={(localUrl) => change({ localUrl })} />
              </Field>
            </div>
            <Field label={t(lang, "setTextModel")}>
              <Input
                mono
                value={model.localModel}
                onChange={(localModel) => change({ localModel })}
                placeholder="qwen2.5:7b"
              />
            </Field>
            <p style={hintText}>{t(lang, "setLocalHint")}</p>
          </>
        ) : null}

        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
          {model.mode !== "default" ? (
            <Button onClick={() => void test()} disabled={check === "testing"}>
              {check === "testing" ? t(lang, "setTesting") : t(lang, "setTestConnection")}
            </Button>
          ) : null}
          <Button primary onClick={() => void save()} disabled={!dirty || keyMissing}>
            {t(lang, "setSave")}
          </Button>
          <CheckLine check={check} saved={justSaved && !dirty} dirty={dirty} lang={lang} />
        </div>
      </Card>

      <Card title={t(lang, "setVoice")}>
        <Toggle
          label={t(lang, "setVoiceAloud")}
          hint={t(lang, "setVoiceAloudHint")}
          on={settings.voiceOutput}
          onChange={(voiceOutput) => void set({ voiceOutput })}
        />
      </Card>

      <Card title={t(lang, "setLanguage")} hint={t(lang, "setLanguageHint")}>
        <Segmented<UiLanguage>
          value={lang}
          onChange={(language) => void set({ language })}
          options={[
            { value: "zh", label: "中文" },
            { value: "en", label: "English" },
          ]}
        />
      </Card>

    </div>
  );
}

function CheckLine(props: {
  check: ModelCheckResult | "testing" | null;
  saved: boolean;
  dirty: boolean;
  lang: UiLanguage;
}) {
  const { check, lang } = props;
  let text = "";
  let color = ui.muted;
  if (check && check !== "testing") {
    if (check.ok) {
      text = t(lang, "setTestOk", { ms: check.ms });
      color = ui.ok;
    } else {
      text = check.message === "agent-down" ? t(lang, "agentDown") : t(lang, "setTestFail", { message: check.message });
      color = ui.error;
    }
  } else if (props.saved) {
    text = `✓ ${t(lang, "setSaved")}`;
    color = ui.ok;
  } else if (props.dirty) text = t(lang, "setUnsaved");
  return (
    <span
      style={{ fontSize: 13, color, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      title={text}
    >
      {text}
    </span>
  );
}

const hintText = { margin: 0, fontSize: 12.5, color: ui.faint, lineHeight: 1.5 } as const;
const link = { color: ui.cyan, textDecoration: "none" } as const;
