import { api } from "@/lib/orpc/server";
import { LineAutoReplyEditor } from "./line-auto-reply-editor";

export default async function LinePage() {
  const { defs, values, panel, defaultPanel, configured } = await api.line.templates();
  return (
    <LineAutoReplyEditor
      defs={defs}
      initial={values}
      initialPanel={panel}
      defaultPanel={defaultPanel}
      configured={configured}
    />
  );
}
