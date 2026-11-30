import type { Metadata } from "next";
import { getLpContent } from "@/lib/lp-content/server";
import { api } from "@/lib/orpc/server";
import { ChatIcon } from "../contact-buttons";
import { EntryForm } from "./entry-form";

export const metadata: Metadata = {
  title: "フォーム",
  robots: { index: false, follow: false },
};

/**
 * LINE から開くフォーム（/form?t=<トークン>）。
 * トークンは LINE のトークで送ったリンクに付いていて、どの LINE の人の回答かを表す。
 */
export default async function FormPage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const { t } = await searchParams;
  const token = (Array.isArray(t) ? t[0] : t)?.slice(0, 200);
  const [{ status, config, initial }, content] = await Promise.all([api.entry.form({ token }), getLpContent()]);

  return (
    <div className="bg-sky px-5 py-10 md:py-16">
      <div className="mx-auto max-w-xl">
        <p className="text-sm font-bold text-mist">{content.basic.serviceName}</p>
        <h1 className="mt-2 text-2xl leading-snug font-bold md:text-3xl">{config.title}</h1>
        {config.description && <p className="mt-3 leading-8 whitespace-pre-wrap text-mist">{config.description}</p>}

        <div className="mt-8 rounded-3xl border border-ink/10 bg-white p-5 shadow-[0_2px_0_rgba(20,33,61,0.06)] sm:p-8">
          {status === "ok" && token ? (
            <EntryForm config={config} token={token} initial={initial} />
          ) : (
            <div className="flex flex-col items-center gap-5 py-4 text-center">
              <p className="leading-8">
                {status === "invalid" ? (
                  <>
                    このリンクは有効期限が切れています。
                    <br />
                    お手数ですが、LINE のトークでご連絡ください。担当者からご案内します。
                  </>
                ) : (
                  <>
                    このフォームは、公式 LINE のトークから開いてください。
                    <br />
                    友だち追加すると、フォームのご案内が届きます。
                  </>
                )}
              </p>
              <a
                href={content.contact.lineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-14 items-center justify-center gap-2.5 rounded-full bg-line px-7 font-bold whitespace-nowrap text-white shadow-[0_6px_0_#04a044] hover:bg-[#05b34c]"
              >
                <ChatIcon className="size-6" />
                {content.contact.lineLabel}
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
