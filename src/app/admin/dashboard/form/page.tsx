import { DEFAULT_ENTRY_FORM_CONFIG } from "@/lib/entry-form/config";
import { LP_ROOT_CLASS } from "@/lib/fonts";
import { api } from "@/lib/orpc/server";
import { FormEditor } from "./form-editor";

export default async function FormSettingsPage() {
  const config = await api.entry.config();
  return <FormEditor initial={config} defaults={DEFAULT_ENTRY_FORM_CONFIG} previewClassName={LP_ROOT_CLASS} />;
}
