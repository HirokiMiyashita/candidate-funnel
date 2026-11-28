import { api } from "@/lib/orpc/server";
import { LineAutoReplyEditor } from "./line-auto-reply-editor";

export default async function LinePage() {
  const { defs, values, panel, defaultPanel, businessHours, now, configured } = await api.line.templates();
  return (
    <LineAutoReplyEditor
      defs={defs}
      initial={values}
      initialPanel={panel}
      defaultPanel={defaultPanel}
      initialHours={businessHours}
      now={now}
      configured={configured}
    />
  );
}
