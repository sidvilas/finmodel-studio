import { AlertTriangle, ExternalLink } from 'lucide-react';

/** Plain-language guide: what AI does, what leaves the browser, and how to get a key. Shown in the AI settings and in the Hub. */
export function AiGuide({ compact = false }: { compact?: boolean }) {
  return (
    <div className="space-y-4 text-sm text-slate-700">
      <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
        <AlertTriangle size={18} className="mt-0.5 shrink-0" />
        <div><b>Do not use confidential data with AI turned on.</b> The text you ask the AI to read, and the headline results used to write commentary, are sent to the company that runs the AI (Anthropic or Google). Treat it like emailing that text outside your firm. Remove client names, use rounded or sample numbers, and check your firm's policy first. Some free plans let the provider use what you send to improve its products. Read the provider's data terms for the plan your key is on.</div>
      </div>

      <section>
        <div className="mb-1 font-bold text-navy-900">What AI does here, and what it does not</div>
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead><tr><th className="th text-left">Without a key</th><th className="th text-left">With a key (optional)</th></tr></thead>
          <tbody>
            <tr><td className="border-b border-slate-100 p-2 align-top">Files and pasted text are read by fixed rules and a small built-in classifier. Lines that are unclear go to a confirm list.</td><td className="border-b border-slate-100 p-2 align-top">The AI reads messy or unusual layouts and proposes inputs. You still confirm each one.</td></tr>
            <tr><td className="border-b border-slate-100 p-2 align-top">Policy documents are scanned for topics by keyword.</td><td className="border-b border-slate-100 p-2 align-top">The AI suggests rules from the document, each with the exact quoted line. A quote that is not found in your text is thrown away.</td></tr>
            <tr><td className="border-b border-slate-100 p-2 align-top">Commentary is written from fixed templates filled with the model's numbers.</td><td className="border-b border-slate-100 p-2 align-top">The AI rewrites the commentary in smoother wording, using only numbers the model produced.</td></tr>
            <tr><td className="p-2 align-top"><b>All calculations are fixed code and Excel formulas.</b> Same inputs always give the same numbers.</td><td className="p-2 align-top"><b>The AI never calculates and never changes a number by itself.</b> Its wording can differ each time you ask. The numbers cannot.</td></tr>
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-500">Using AI is optional. The tool is complete without it.</p>
      </section>

      <section>
        <div className="mb-1 font-bold text-navy-900">How to get a key</div>
        <p className="mb-2 text-xs text-slate-500">An API key is a long secret code that lets this page ask an AI provider for help on your account. A chat subscription such as the Claude or Gemini app is not the same thing and does not give you a key.</p>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="mb-1 font-semibold">Option A: Anthropic Claude (paid, pay per use)</div>
            <ol className="list-decimal space-y-1 pl-4 text-xs">
              <li>Open <a className="inline-flex items-center gap-0.5 text-navy-700 underline" href="https://console.anthropic.com" target="_blank" rel="noreferrer">console.anthropic.com <ExternalLink size={10} /></a> and sign up with an email or Google account.</li>
              <li>Add a payment method and buy a small amount of credit under billing. Creating a key is free, using it costs money. A few dollars is plenty for trying this tool.</li>
              <li>Open API keys, press Create key, give it a name such as "Model Studio".</li>
              <li>Copy the key straight away. It is shown only once. It starts with sk-ant-.</li>
              <li>Come back here, choose Anthropic Claude, paste the key, and press Save.</li>
            </ol>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="mb-1 font-semibold">Option B: Google Gemini (has a free tier with limits)</div>
            <ol className="list-decimal space-y-1 pl-4 text-xs">
              <li>Open <a className="inline-flex items-center gap-0.5 text-navy-700 underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey <ExternalLink size={10} /></a> and sign in with a Google account.</li>
              <li>Accept the terms. Press Create API key and choose a project, or let it create one.</li>
              <li>Copy the key. It starts with AIza.</li>
              <li>Come back here, choose Google Gemini, paste the key, and press Save.</li>
              <li>Free use has daily limits, and free-tier content may be used by Google to improve its products. Do not send anything confidential.</li>
            </ol>
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">Provider screens change from time to time. If a button has moved, look for "API keys" in the provider's menu.</p>
      </section>

      {!compact && (
        <section>
          <div className="mb-1 font-bold text-navy-900">Keeping the key safe</div>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            <li>The key is stored only in this browser, on this device. Anyone who can use this browser profile could use the key. Press Remove key when you are done on a shared computer.</li>
            <li>Never paste the key into a chat, an email or a shared file.</li>
            <li>Set a monthly spend limit in the provider's console, and delete the key there if you think it has leaked.</li>
          </ul>
        </section>
      )}
    </div>
  );
}
