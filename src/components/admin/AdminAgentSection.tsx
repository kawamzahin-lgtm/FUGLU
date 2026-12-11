import { useState, type FormEvent, type RefObject } from 'react';
import {
  Bot,
  Cpu,
  Film,
  MessageSquareHeart,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AgentPermissionKey,
  AgentPlatformConfig,
  Category,
  Language,
  Product,
} from '../../lib/commerce';

export interface GeneratedSeoPack {
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  descriptionBn: string;
  descriptionEn: string;
  seoTitle: string;
  seoDescription: string;
  tags: string[];
}

interface AdminAgentSectionProps {
  lang: Language;
  agentConfig: AgentPlatformConfig;
  setAgentConfig: (next: AgentPlatformConfig) => void;
  categories: Category[];
  products: Product[];
  onSaveAgentConfig: (e: FormEvent) => Promise<void>;
  onTestWorkerAi: () => Promise<void>;
  onRunAgentCommand: (instruction: string, confirmHighRisk?: boolean) => Promise<void>;
  pendingApproval?: { instruction: string; commandType: string; message: string } | null;
  onCancelPendingApproval?: () => void;
  aiBusy: boolean;
  workerStatusText: string;
  agentCommandOutput: string;
  seoTopic: string;
  setSeoTopic: (v: string) => void;
  seoCategoryName: string;
  setSeoCategoryName: (v: string) => void;
  generatedSeoPack: GeneratedSeoPack | null;
  onGenerateSeoPack: (e: FormEvent) => Promise<void>;
  onApplySeoPackToProductForm: (pack: GeneratedSeoPack) => void;
  renderingReel: boolean;
  videoUrl: string;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onRenderPromoReel: (product: Product) => Promise<void>;
}

const PERMISSION_LABELS: { key: AgentPermissionKey; labelEn: string; labelBn: string }[] = [
  { key: 'read_only', labelEn: 'Read-only Catalog & Analytics', labelBn: 'শুধু রিড-অনলি ক্যাটালগ' },
  { key: 'content_editing', labelEn: 'SEO & Copy Generation', labelBn: 'SEO ও বিবরণ তৈরি' },
  { key: 'product_management', labelEn: 'Product CRUD in Supabase', labelBn: 'প্রোডাক্ট ম্যানেজমেন্ট' },
  { key: 'inventory_management', labelEn: 'Live Stock Updates', labelBn: 'ইনভেন্টরি ও স্টক কন্ট্রোল' },
  { key: 'cms_management', labelEn: 'CMS & Merchandising', labelBn: 'CMS ম্যানেজমেন্ট' },
];

export function AdminAgentSection({
  lang,
  agentConfig,
  setAgentConfig,
  categories,
  products,
  onSaveAgentConfig,
  onTestWorkerAi,
  onRunAgentCommand,
  pendingApproval,
  onCancelPendingApproval,
  aiBusy,
  workerStatusText,
  agentCommandOutput,
  seoTopic,
  setSeoTopic,
  seoCategoryName,
  setSeoCategoryName,
  generatedSeoPack,
  onGenerateSeoPack,
  onApplySeoPackToProductForm,
  renderingReel,
  videoUrl,
  canvasRef,
  onRenderPromoReel,
}: AdminAgentSectionProps) {
  const [agentInstruction, setAgentInstruction] = useState('');

  function togglePermission(key: AgentPermissionKey, checked: boolean) {
    setAgentConfig({
      ...agentConfig,
      agentA: {
        ...agentConfig.agentA,
        permissions: {
          ...agentConfig.agentA.permissions,
          full_approved_website_management: false,
          [key]: checked,
        },
      },
    });
  }

  return (
    <div className="space-y-8">
      {/* SECTION 01 + 02: CLOUDFLARE WORKERS GEMINI RUNTIME & AGENT B */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-6 atelier-panel p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#11110F]/10 pb-4">
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-[0.18em] text-[#8F6E2C] font-sans-ui font-semibold flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" />
                <span>01 · Edge Worker Runtime (Gemini Free Tier)</span>
              </div>
              <h2 className="font-display text-xl font-semibold text-[#11110F]">
                {lang === 'bn'
                  ? 'ক্লাউডফ্লেয়ার ওয়ার্কার ও জেমিনি কানেকশন'
                  : 'Cloudflare Workers + Gemini AI Runtime'}
              </h2>
            </div>
            <button
              type="button"
              disabled={aiBusy}
              onClick={onTestWorkerAi}
              className="atelier-btn-secondary px-4 py-2 text-xs disabled:opacity-50"
            >
              {aiBusy ? 'Testing...' : 'Test Gemini Worker'}
            </button>
          </div>

          <div className="p-4 rounded-xl bg-[#F3EEE3] border border-[#11110F]/10 space-y-2 text-xs text-[#5C574E] leading-relaxed">
            <div>
              Model: <span className="font-mono-num text-[#8F6E2C] font-semibold">gemini-4-hydrogen</span> (Serverless Edge via{' '}
              <span className="font-mono-num text-[#11110F]">/api/agent-a</span> &{' '}
              <span className="font-mono-num text-[#11110F]">/api/agent-b</span>)
            </div>
            <p>
              {lang === 'bn'
                ? 'API কী ব্রাউজার বা Supabase টেবিলে রাখা হয় না — এটি Cloudflare Worker Secrets (GEMINI_API_KEY) থেকে নিরাপদে ব্যবহৃত হয়।'
                : 'GEMINI_API_KEY lives exclusively inside Cloudflare Worker Secrets / Server Environment — never in client code or database rows.'}
            </p>
          </div>

          {workerStatusText && (
            <div className="p-3.5 rounded-lg bg-[#F3EEE3] border border-[#C8A45D]/50 text-xs text-[#11110F]">
              {workerStatusText}
            </div>
          )}

          {/* Agent A Command Console */}
          <div className="pt-2 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[11px] uppercase tracking-wider text-[#8F6E2C] font-semibold flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Agent A · Natural-Language Supabase CMS Console</span>
              </div>
            </div>
            <div className="flex gap-2">
              <input
                value={agentInstruction}
                onChange={(e) => setAgentInstruction(e.target.value)}
                placeholder="e.g. 'Update price of Rose-Copper Buckle Velvet Mules to 3400' or 'Set stock to 15'"
                className="atelier-input flex-1 text-xs py-2.5"
              />
              <button
                type="button"
                disabled={aiBusy || !agentInstruction.trim()}
                onClick={() => {
                  const cmd = agentInstruction.trim();
                  setAgentInstruction('');
                  void onRunAgentCommand(cmd);
                }}
                className="atelier-btn-primary px-4 py-2 text-xs disabled:opacity-50 flex items-center gap-1.5 shrink-0"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>Execute</span>
              </button>
            </div>
            {pendingApproval && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3 text-xs text-amber-950">
                <div className="font-semibold">
                  High-Risk Command Confirmation Required ({pendingApproval.commandType})
                </div>
                <p className="leading-relaxed">{pendingApproval.message}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void onRunAgentCommand(pendingApproval.instruction, true)}
                    className="atelier-btn-primary px-4 py-2 text-xs disabled:opacity-50"
                  >
                    Confirm High-Risk Action
                  </button>
                  <button
                    type="button"
                    onClick={onCancelPendingApproval}
                    className="atelier-btn-secondary px-4 py-2 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {agentCommandOutput && (
              <pre className="p-3.5 rounded-lg bg-[#F3EEE3] border border-[#11110F]/12 text-xs text-[#11110F] whitespace-pre-wrap font-sans-ui max-h-48 overflow-y-auto">
                {agentCommandOutput}
              </pre>
            )}
          </div>
        </div>

        {/* AGENT B & GOVERNANCE */}
        <form
          onSubmit={onSaveAgentConfig}
          className="xl:col-span-6 atelier-panel border-[#C8A45D]/40 p-6 space-y-5"
        >
          <div className="space-y-1 border-b border-[#11110F]/10 pb-4">
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#8F6E2C] font-sans-ui font-semibold flex items-center gap-1.5">
              <MessageSquareHeart className="w-3.5 h-3.5" />
              <span>02 · Agent B & Agent A Permissions</span>
            </div>
            <h2 className="font-display text-xl font-semibold text-[#11110F]">
              {lang === 'bn' ? 'কাস্টমার সার্ভিস AI ও গভর্ন্যান্স' : 'Storefront Concierge & Permissions'}
            </h2>
          </div>

          <div className="p-4 rounded-xl bg-[#F3EEE3] border border-[#C8A45D]/35 space-y-3">
            <div className="flex items-center justify-between border-b border-[#11110F]/10 pb-2.5">
              <div>
                <div className="text-xs font-semibold text-[#8F6E2C]">
                  Agent B · 24/7 Storefront Concierge
                </div>
                <div className="text-[11px] text-[#5C574E]">
                  Grounded in live Supabase products, stock & order verification · Escalates to support_tickets
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#11110F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={agentConfig.agentB.enabled}
                  onChange={(e) =>
                    setAgentConfig({
                      ...agentConfig,
                      agentB: { ...agentConfig.agentB, enabled: e.target.checked },
                    })
                  }
                  className="accent-[#11110F]"
                />
                <span>Active</span>
              </label>
            </div>
            <label className="flex items-center justify-between p-2.5 rounded-lg bg-[#FAF7F0] border border-[#11110F]/12 text-xs cursor-pointer">
              <span className="text-[#11110F] font-medium">
                {lang === 'bn'
                  ? 'হাই-রিস্ক কমান্ডের আগে অনুমোদন বাধ্যতামূলক'
                  : 'Require Admin Approval for High-Risk Actions (e.g. Delete Product)'}
              </span>
              <input
                type="checkbox"
                checked={agentConfig.agentA.requireApprovalForHighRisk}
                onChange={(e) =>
                  setAgentConfig({
                    ...agentConfig,
                    agentA: {
                      ...agentConfig.agentA,
                      requireApprovalForHighRisk: e.target.checked,
                    },
                  })
                }
                className="accent-[#11110F]"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {PERMISSION_LABELS.map((perm) => {
                const checked = Boolean(agentConfig.agentA.permissions[perm.key]);
                return (
                  <label
                    key={perm.key}
                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      checked
                        ? 'bg-[#FAF7F0] border-[#C8A45D] text-[#11110F]'
                        : 'bg-[#FAF7F0]/60 border-[#11110F]/12 text-[#5C574E]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => togglePermission(perm.key, e.target.checked)}
                      className="accent-[#11110F]"
                    />
                    <span className="leading-snug">{lang === 'bn' ? perm.labelBn : perm.labelEn}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <button type="submit" className="atelier-btn-primary w-full py-2.5 text-xs">
            Save Agent Governance Settings
          </button>
        </form>
      </div>

      {/* SECTION 03: AGENT A SEO & COPY STUDIO + PROMO REEL GENERATOR */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form onSubmit={onGenerateSeoPack} className="xl:col-span-6 atelier-panel p-6 space-y-4">
          <div className="space-y-1">
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#8F6E2C] font-sans-ui font-semibold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>03 · Agent A SEO & Bilingual Product Pack</span>
            </div>
            <h3 className="font-display text-xl font-semibold text-[#11110F]">
              Generate Product Copy, SEO Title, Meta Description & Tags
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              value={seoTopic}
              onChange={(e) => setSeoTopic(e.target.value)}
              placeholder="e.g. Emerald Velvet Eid Three-Piece"
              className="sm:col-span-2 atelier-input text-xs py-2.5"
            />
            <select
              aria-label="SEO Category Context"
              value={seoCategoryName}
              onChange={(e) => setSeoCategoryName(e.target.value)}
              className="atelier-input text-xs py-2.5"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.nameEn}>
                  {c.nameEn}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={aiBusy || !seoTopic.trim()}
            className="atelier-btn-primary px-5 py-2.5 text-xs disabled:opacity-50"
          >
            {aiBusy ? 'Generating via Gemini...' : 'Generate Bilingual SEO Pack'}
          </button>

          {generatedSeoPack && (
            <div className="p-4 rounded-xl bg-[#F3EEE3] border border-[#C8A45D]/45 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#11110F]/10">
                <span className="font-semibold text-[#11110F]">{generatedSeoPack.titleEn}</span>
                <button
                  type="button"
                  onClick={() => onApplySeoPackToProductForm(generatedSeoPack)}
                  className="px-3 py-1 rounded bg-[#11110F] text-[#C8A45D] font-semibold text-[11px]"
                >
                  Send to Product Form
                </button>
              </div>
              <div className="text-[#11110F]">BN: {generatedSeoPack.titleBn}</div>
              <div className="text-[#5C574E]">SEO Title: {generatedSeoPack.seoTitle}</div>
              <div className="text-[#5C574E]">SEO Desc: {generatedSeoPack.seoDescription}</div>
              <div className="text-[#8F6E2C] font-mono-num">
                Tags: {generatedSeoPack.tags.join(', ')}
              </div>
            </div>
          )}
        </form>

        <div className="xl:col-span-6 atelier-panel p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#11110F]/10 pb-3">
            <h3 className="font-display text-lg font-semibold text-[#11110F] flex items-center gap-2">
              <Film className="w-4 h-4 text-[#8F6E2C]" />
              <span>Promotional Video Reel Generator</span>
            </h3>
            {products[0] && (
              <button
                type="button"
                disabled={renderingReel}
                onClick={() => onRenderPromoReel(products[0])}
                className="atelier-btn-secondary px-4 py-2 text-xs disabled:opacity-40"
              >
                {renderingReel ? 'Rendering...' : 'Render Product Reel'}
              </button>
            )}
          </div>
          <canvas ref={canvasRef} width={640} height={360} className="hidden" />
          {videoUrl ? (
            <div className="space-y-3">
              <video
                src={videoUrl}
                controls
                className="w-full rounded-lg border border-[#11110F]/15"
              />
              <a
                href={videoUrl}
                download="fuglu-promo-reel.webm"
                className="inline-block text-xs text-[#8F6E2C] hover:text-[#11110F] underline"
              >
                Download Promo Reel (.webm)
              </a>
            </div>
          ) : (
            <p className="text-xs text-[#5C574E] leading-relaxed">
              Generate a client-side Ken Burns motion reel (.webm) from your featured product imagery
              for Facebook and Instagram campaigns.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
