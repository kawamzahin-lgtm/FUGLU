import { useState, type FormEvent, type RefObject } from 'react';
import {
  Bot,
  CheckCircle2,
  Cpu,
  Film,
  KeyRound,
  MessageSquareHeart,
  Play,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  AIProviderConfig,
  AIProviderType,
  AgentAuditLogEntry,
  AgentPendingApproval,
  AgentPermissionKey,
  AgentPlatformConfig,
  Category,
  Language,
  Product,
} from '../../lib/commerce';

interface AdminAgentSectionProps {
  lang: Language;
  aiConfig: AIProviderConfig;
  setAiConfig: (next: AIProviderConfig) => void;
  agentConfig: AgentPlatformConfig;
  setAgentConfig: (next: AgentPlatformConfig) => void;
  agentAuditLogs: AgentAuditLogEntry[];
  agentApprovals: AgentPendingApproval[];
  envSecretConfigured: boolean;
  maskedSecretPreview: string;
  categories: Category[];
  products: Product[];
  onSaveAiConfig: (e: FormEvent) => Promise<void>;
  onTestAiConnection: () => Promise<void>;
  onSaveAgentConfig: (e: FormEvent) => Promise<void>;
  onRunAgentTool: (toolName: string, args?: Record<string, unknown>) => Promise<void>;
  onRunAgentCommand: (instruction: string) => Promise<void>;
  onApprovalDecision: (approvalId: string, decision: 'approved' | 'rejected') => Promise<void>;
  aiBusy: boolean;
  agentCommandOutput: string;
  aiTopic: string;
  setAiTopic: (v: string) => void;
  aiMode: 'copy' | 'image_prompt' | 'promo_video_script';
  setAiMode: (m: 'copy' | 'image_prompt' | 'promo_video_script') => void;
  aiOutput: string;
  onGenerateAiCopy: (e: FormEvent) => Promise<void>;
  renderingReel: boolean;
  videoUrl: string;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onRenderPromoReel: (product: Product) => Promise<void>;
}

const PERMISSION_LABELS: { key: AgentPermissionKey; labelEn: string; labelBn: string }[] = [
  { key: 'read_only', labelEn: 'Read-only Analytics & Catalog', labelBn: 'শুধু রিড-অনলি রিপোর্ট ও ক্যাটালগ' },
  { key: 'content_editing', labelEn: 'Content & Copy Editing', labelBn: 'কন্টেন্ট ও বিবরণ এডিটিং' },
  { key: 'product_management', labelEn: 'Product Management', labelBn: 'প্রোডাক্ট ম্যানেজমেন্ট' },
  { key: 'product_image_management', labelEn: 'Product Image Management', labelBn: 'প্রোডাক্ট ছবি ম্যানেজমেন্ট' },
  { key: 'inventory_management', labelEn: 'Inventory & Stock Control', labelBn: 'ইনভেন্টরি ও স্টক কন্ট্রোল' },
  { key: 'order_management', labelEn: 'Order Status Management (Approval Gated)', labelBn: 'অর্ডার স্ট্যাটাস ম্যানেজমেন্ট' },
  { key: 'customer_support_tools', labelEn: 'Customer Support Tools', labelBn: 'কাস্টমার সাপোর্ট টুলস' },
  { key: 'cms_management', labelEn: 'Full CMS Management', labelBn: 'ফুল CMS ম্যানেজমেন্ট' },
  { key: 'full_approved_website_management', labelEn: 'Full Approved Website Management', labelBn: 'সম্পূর্ণ অনুমোদিত ওয়েবসাইট ম্যানেজমেন্ট' },
];

export function AdminAgentSection({
  lang,
  aiConfig,
  setAiConfig,
  agentConfig,
  setAgentConfig,
  agentAuditLogs,
  agentApprovals,
  envSecretConfigured,
  maskedSecretPreview,
  products,
  onSaveAiConfig,
  onTestAiConnection,
  onSaveAgentConfig,
  onRunAgentTool,
  onRunAgentCommand,
  onApprovalDecision,
  aiBusy,
  agentCommandOutput,
  aiTopic,
  setAiTopic,
  aiMode,
  setAiMode,
  aiOutput,
  onGenerateAiCopy,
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
          [key]: checked,
        },
      },
    });
  }

  const pendingApprovalsCount = agentApprovals.filter((a) => a.status === 'pending').length;

  return (
    <div className="space-y-8">
      {/* SECTION 01 + 02: AI PROVIDER RUNTIME & AGENT B CUSTOMER SERVICE */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={onSaveAiConfig}
          className="xl:col-span-7 atelier-panel p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F4EFE6]/10 pb-4">
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" />
                <span>01 · Model Runtime & Secrets</span>
              </div>
              <h2 className="font-display text-xl font-semibold text-[#F4EFE6]">
                {lang === 'bn'
                  ? 'সেলফ-হোস্টেড ও মাল্টি-প্রোভাইডার AI সেটআপ'
                  : 'Self-Hosted & Multi-Provider LLM Configuration'}
              </h2>
              <p className="text-[11px] text-[#A9A297]">
                Tenant ID: <span className="font-mono-num text-[#CE8B73]">{aiConfig.tenantId}</span>
              </p>
            </div>
            <div className="text-right text-xs space-y-1 bg-[#0B1211] border border-[#F4EFE6]/10 rounded-lg px-3 py-2">
              <div
                className={`inline-flex items-center gap-1.5 font-mono-num ${
                  envSecretConfigured ? 'text-[#CE8B73]' : 'text-amber-300'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>
                  {envSecretConfigured
                    ? `Secret Active (${maskedSecretPreview || '••••'})`
                    : 'Env Secret Unset'}
                </span>
              </div>
              <div className="text-[11px] text-[#A9A297]">
                Status:{' '}
                <span
                  className={
                    aiConfig.connectionStatus === 'connected'
                      ? 'text-emerald-300'
                      : aiConfig.connectionStatus === 'error'
                        ? 'text-red-300'
                        : 'text-[#A9A297]'
                  }
                >
                  {aiConfig.connectionStatus}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs text-[#A9A297] mb-1.5">Active AI Provider</label>
              <select
                aria-label="Active AI Provider"
                value={aiConfig.activeProvider}
                onChange={(e) => {
                  const next = e.target.value as AIProviderType;
                  setAiConfig({
                    ...aiConfig,
                    activeProvider: next,
                    envSecretVarName:
                      next === 'gemini'
                        ? 'GEMINI_API_KEY'
                        : next === 'self-hosted-llm'
                          ? 'SELF_HOSTED_LLM_KEY'
                          : next === 'openai-compatible'
                            ? 'OPENAI_API_KEY'
                            : next === 'anthropic-compatible'
                              ? 'ANTHROPIC_API_KEY'
                              : 'CUSTOM_AI_API_KEY',
                    modelName:
                      next === 'gemini'
                        ? 'gemini-4-hydrogen'
                        : next === 'self-hosted-llm'
                          ? 'qwen2.5-14b-instruct'
                          : next === 'openai-compatible'
                            ? 'gpt-4o-mini'
                            : next === 'anthropic-compatible'
                              ? 'claude-3-5-sonnet-latest'
                              : 'custom-model',
                  });
                }}
                className="atelier-input text-xs py-2.5"
              >
                <option value="gemini">Google Gemini (Server SDK)</option>
                <option value="self-hosted-llm">Self-Hosted Open-Weight LLM (vLLM / Ollama / TGI)</option>
                <option value="openai-compatible">OpenAI-Compatible Gateway</option>
                <option value="anthropic-compatible">Anthropic-Compatible Gateway</option>
                <option value="custom-webhook">Custom REST / Webhook Endpoint</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A9A297] mb-1.5">Model Identifier</label>
              <input
                value={aiConfig.modelName}
                onChange={(e) => setAiConfig({ ...aiConfig, modelName: e.target.value })}
                className="atelier-input text-xs py-2.5 font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs text-[#A9A297] mb-1.5">
                {aiConfig.activeProvider === 'gemini'
                  ? 'Optional Custom Gateway URL'
                  : 'Provider Endpoint Base URL (https://)'}
              </label>
              <input
                value={aiConfig.baseUrl}
                onChange={(e) => setAiConfig({ ...aiConfig, baseUrl: e.target.value })}
                placeholder="https://llm.your-domain.com/v1"
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A9A297] mb-1.5">
                Server Env Secret Variable Name
              </label>
              <input
                value={aiConfig.envSecretVarName}
                onChange={(e) =>
                  setAiConfig({ ...aiConfig, envSecretVarName: e.target.value.toUpperCase() })
                }
                placeholder="SELF_HOSTED_LLM_KEY"
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#A9A297] mb-1.5">
                MCP / Agent Tool Endpoint (Optional)
              </label>
              <input
                value={aiConfig.mcpServerUrl || ''}
                onChange={(e) => setAiConfig({ ...aiConfig, mcpServerUrl: e.target.value })}
                placeholder="https://mcp.your-domain.com/sse"
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A9A297] mb-1.5">Timeout (ms)</label>
              <input
                type="number"
                value={aiConfig.timeoutMs}
                onChange={(e) =>
                  setAiConfig({ ...aiConfig, timeoutMs: Math.max(2000, Number(e.target.value)) })
                }
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A9A297] mb-1.5">Daily Request Cap</label>
              <input
                type="number"
                value={aiConfig.dailyRequestLimit}
                onChange={(e) =>
                  setAiConfig({
                    ...aiConfig,
                    dailyRequestLimit: Math.max(10, Number(e.target.value)),
                  })
                }
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#A9A297] mb-1.5">
              Agent B Customer Care Tone (Bengali Instruction)
            </label>
            <textarea
              rows={2}
              value={aiConfig.systemInstructionBn}
              onChange={(e) => setAiConfig({ ...aiConfig, systemInstructionBn: e.target.value })}
              className="atelier-input text-xs py-2"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap gap-4 text-xs text-[#F4EFE6]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiConfig.features.autoReply}
                  onChange={(e) =>
                    setAiConfig({
                      ...aiConfig,
                      features: { ...aiConfig.features, autoReply: e.target.checked },
                    })
                  }
                  className="accent-[#CE8B73]"
                />
                <span>Customer Auto-Reply</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiConfig.features.stockAssistant}
                  onChange={(e) =>
                    setAiConfig({
                      ...aiConfig,
                      features: { ...aiConfig.features, stockAssistant: e.target.checked },
                    })
                  }
                  className="accent-[#CE8B73]"
                />
                <span>Live Stock Grounding</span>
              </label>
            </div>
            <div className="text-[11px] font-mono-num text-[#A9A297]">
              Usage Today: {aiConfig.requestsToday}/{aiConfig.dailyRequestLimit} req ·{' '}
              {aiConfig.tokensUsedToday} tokens
            </div>
          </div>

          {aiConfig.lastTestError && (
            <div className="p-3 rounded-lg bg-red-950/50 border border-red-400/30 text-[11px] text-red-200">
              Last Test Error: {aiConfig.lastTestError}
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-1">
            <button type="submit" className="atelier-btn-primary px-5 py-2.5 text-xs">
              Save AI Provider Config
            </button>
            <button
              type="button"
              disabled={aiBusy}
              onClick={onTestAiConnection}
              className="atelier-btn-secondary px-4 py-2.5 text-xs disabled:opacity-50"
            >
              {aiBusy ? 'Testing...' : 'Test Connection'}
            </button>
          </div>
        </form>

        {/* AGENT B: CUSTOMER SERVICE AGENT & GOVERNANCE */}
        <form
          onSubmit={onSaveAgentConfig}
          className="xl:col-span-5 atelier-panel border-[#CE8B73]/30 p-6 space-y-5"
        >
          <div className="space-y-1 border-b border-[#F4EFE6]/10 pb-4">
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui flex items-center gap-1.5">
              <MessageSquareHeart className="w-3.5 h-3.5" />
              <span>02 · Agent B — Customer Service AI</span>
            </div>
            <h2 className="font-display text-xl font-semibold text-[#F4EFE6]">
              {lang === 'bn'
                ? 'কাস্টমার সার্ভিস এজেন্ট ও গভর্ন্যান্স'
                : 'Customer Service & Governance'}
            </h2>
            <p className="text-xs text-[#A9A297] leading-relaxed">
              {lang === 'bn'
                ? 'AI বন্ধ থাকলেও সব ম্যানুয়াল CMS কন্ট্রোল সম্পূর্ণ সচল থাকবে।'
                : 'Manual Admin CMS always remains fully operational even if both AI agents are paused.'}
            </p>
          </div>

          <div>
            <label className="block text-xs text-[#A9A297] mb-1.5">Website Management Mode</label>
            <select
              value={agentConfig.managementMode}
              onChange={(e) =>
                setAgentConfig({
                  ...agentConfig,
                  managementMode: e.target.value as 'manual_and_assisted' | 'manual_only',
                })
              }
              className="atelier-input text-xs py-2.5"
            >
              <option value="manual_and_assisted">Manual CMS + Authorized Agent A</option>
              <option value="manual_only">Manual CMS Only (All Agent Actions Off)</option>
            </select>
          </div>

          <div className="p-4 rounded-xl bg-[#0B1211] border border-[#CE8B73]/25 space-y-3.5">
            <div className="flex items-center justify-between border-b border-[#F4EFE6]/10 pb-2.5">
              <div>
                <div className="text-xs font-semibold text-[#CE8B73]">
                  Agent B · Storefront Concierge
                </div>
                <div className="text-[11px] text-[#A9A297]">
                  Strictly read-only · Zero admin privileges
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#F4EFE6] cursor-pointer">
                <input
                  type="checkbox"
                  checked={agentConfig.agentB.enabled}
                  onChange={(e) =>
                    setAgentConfig({
                      ...agentConfig,
                      agentB: { ...agentConfig.agentB, enabled: e.target.checked },
                    })
                  }
                  className="accent-[#CE8B73]"
                />
                <span>Active</span>
              </label>
            </div>
            <div className="space-y-2.5 text-xs">
              <label className="flex items-center gap-2.5 text-[#F4EFE6] cursor-pointer">
                <input
                  type="checkbox"
                  checked={agentConfig.agentB.allowProductCatalogLookup}
                  onChange={(e) =>
                    setAgentConfig({
                      ...agentConfig,
                      agentB: {
                        ...agentConfig.agentB,
                        allowProductCatalogLookup: e.target.checked,
                      },
                    })
                  }
                  className="accent-[#CE8B73]"
                />
                <span>Grounded Catalog & Live Stock Lookup</span>
              </label>
              <label className="flex items-center gap-2.5 text-[#F4EFE6] cursor-pointer">
                <input
                  type="checkbox"
                  checked={agentConfig.agentB.allowOrderLookupWithVerification}
                  onChange={(e) =>
                    setAgentConfig({
                      ...agentConfig,
                      agentB: {
                        ...agentConfig.agentB,
                        allowOrderLookupWithVerification: e.target.checked,
                      },
                    })
                  }
                  className="accent-[#CE8B73]"
                />
                <span>Verified Order Status Lookup (Session or Order# + Last 4 Phone)</span>
              </label>
              <label className="flex items-center gap-2.5 text-[#F4EFE6] cursor-pointer">
                <input
                  type="checkbox"
                  checked={agentConfig.agentB.allowPolicyFaqLookup}
                  onChange={(e) =>
                    setAgentConfig({
                      ...agentConfig,
                      agentB: { ...agentConfig.agentB, allowPolicyFaqLookup: e.target.checked },
                    })
                  }
                  className="accent-[#CE8B73]"
                />
                <span>FAQ, Delivery & Exchange Policy Lookup</span>
              </label>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#0B1211] border border-[#F4EFE6]/12 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#F4EFE6]">Monthly Subscription Entitlement</span>
              <span className="px-2 py-0.5 rounded bg-[#CE8B73]/15 text-[#CE8B73] font-mono-num text-[10px]">
                {agentConfig.subscription.planStatus}
              </span>
            </div>
            <div className="text-[#A9A297] font-mono-num">
              Plan: {agentConfig.subscription.planLabel} · Cap:{' '}
              {agentConfig.subscription.monthlyRequestQuota.toLocaleString()} req/mo
            </div>
            <div className="text-[11px] text-amber-300/90">
              Billing Integration: {agentConfig.subscription.billingIntegrationStatus} (schema ready
              for future client rental gateway)
            </div>
          </div>

          <button type="submit" className="atelier-btn-primary w-full py-2.5 text-xs">
            Save Agent A & B Governance Settings
          </button>
        </form>
      </div>

      {/* SECTION 03: AGENT A WEBSITE MANAGEMENT AGENT (PERMISSIONS, CONSOLE, APPROVALS & AUDIT) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-6 atelier-panel border-[#CE8B73]/30 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4EFE6]/10 pb-4">
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>03 · Agent A — Website Management Agent</span>
              </div>
              <h3 className="font-display text-xl font-semibold text-[#F4EFE6]">
                Permissions & Tool Console
              </h3>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#F4EFE6] cursor-pointer">
              <input
                type="checkbox"
                checked={agentConfig.agentA.enabled}
                onChange={(e) =>
                  setAgentConfig({
                    ...agentConfig,
                    agentA: { ...agentConfig.agentA, enabled: e.target.checked },
                  })
                }
                className="accent-[#CE8B73]"
              />
              <span className={agentConfig.agentA.enabled ? 'text-[#CE8B73]' : 'text-[#A9A297]'}>
                Agent A Enabled
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            {PERMISSION_LABELS.map((perm) => {
              const checked = Boolean(agentConfig.agentA.permissions[perm.key]);
              return (
                <label
                  key={perm.key}
                  className={`flex items-center gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#0B1211] border-[#CE8B73]/40 text-[#F4EFE6]'
                      : 'bg-[#0B1211]/70 border-[#F4EFE6]/10 text-[#A9A297] hover:border-[#F4EFE6]/25'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => togglePermission(perm.key, e.target.checked)}
                    className="accent-[#CE8B73]"
                  />
                  <span className="leading-snug">{lang === 'bn' ? perm.labelBn : perm.labelEn}</span>
                </label>
              );
            })}
          </div>

          <label className="flex items-start gap-2.5 text-xs text-amber-200 bg-amber-950/30 border border-amber-400/25 rounded-lg p-3.5 cursor-pointer leading-relaxed">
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
              className="mt-0.5 accent-[#CE8B73]"
            />
            <span>
              Require Admin Approval before executing High-Risk Tools (Delete Product, Update Order
              Status, Payment Config)
            </span>
          </label>

          {/* Authorized Agent A Action Console */}
          <div className="pt-4 border-t border-[#F4EFE6]/10 space-y-3.5">
            <div className="text-[11px] uppercase tracking-wider text-[#A9A297]">
              Authorized Action Console
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onRunAgentTool('generate_sales_inventory_report')}
                className="px-3.5 py-2 rounded-lg border border-[#CE8B73]/50 text-xs text-[#CE8B73] hover:bg-[#CE8B73]/10 flex items-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run Sales & Stock Report</span>
              </button>
              <button
                type="button"
                onClick={() => onRunAgentTool('list_low_stock_products', { threshold: 5 })}
                className="atelier-btn-secondary px-3.5 py-2 text-xs"
              >
                Check Low Stock (&le;5)
              </button>
            </div>

            <div className="flex gap-2">
              <input
                value={agentInstruction}
                onChange={(e) => setAgentInstruction(e.target.value)}
                placeholder="Instruction for Agent A (e.g. 'low stock check' or 'generate sales report')"
                className="atelier-input flex-1 text-xs py-2"
              />
              <button
                type="button"
                disabled={aiBusy || !agentInstruction.trim()}
                onClick={() => {
                  onRunAgentCommand(agentInstruction);
                  setAgentInstruction('');
                }}
                className="atelier-btn-primary px-4 py-2 text-xs disabled:opacity-50 flex items-center gap-1.5 shrink-0"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>Execute</span>
              </button>
            </div>

            {agentCommandOutput && (
              <pre className="p-3.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 text-xs text-[#F4EFE6] whitespace-pre-wrap font-sans-ui max-h-52 overflow-y-auto">
                {agentCommandOutput}
              </pre>
            )}
          </div>
        </div>

        {/* High-Risk Pending Approvals + Audit Log */}
        <div className="xl:col-span-6 space-y-6">
          <div className="atelier-panel p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#F4EFE6]/10 pb-3">
              <h3 className="font-display text-lg font-semibold text-[#F4EFE6] flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#CE8B73]" />
                <span>Pending High-Risk Approvals</span>
              </h3>
              <span className="font-mono-num text-xs text-[#CE8B73]">
                {pendingApprovalsCount} pending
              </span>
            </div>
            {agentApprovals.length === 0 ? (
              <p className="text-xs text-[#A9A297]">No high-risk Agent A approvals queued yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                {agentApprovals.map((ap) => (
                  <div
                    key={ap.id}
                    className="p-3.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="text-[#F4EFE6] font-medium truncate">
                        {ap.toolName}{' '}
                        <span className="text-[#CE8B73] font-mono-num">· {ap.status}</span>
                      </div>
                      <div className="text-[#A9A297] mt-0.5 leading-relaxed">{ap.summary}</div>
                    </div>
                    {ap.status === 'pending' && (
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onApprovalDecision(ap.id, 'approved')}
                          className="px-2.5 py-1.5 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 flex items-center gap-1 transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onApprovalDecision(ap.id, 'rejected')}
                          className="px-2.5 py-1.5 rounded bg-red-500/20 text-red-300 hover:bg-red-500/30 flex items-center gap-1 transition-colors"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="atelier-panel p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#F4EFE6]/10 pb-3">
              <h3 className="font-display text-lg font-semibold text-[#F4EFE6]">
                Agent Action Audit Log
              </h3>
              <span className="font-mono-num text-xs text-[#A9A297]">
                {agentAuditLogs.length} entries
              </span>
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-[#F4EFE6]/10 text-xs pr-1">
              {agentAuditLogs.length === 0 ? (
                <p className="text-[#A9A297]">No agent actions logged yet.</p>
              ) : (
                agentAuditLogs.map((log) => (
                  <div key={log.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[#F4EFE6] font-medium">
                        {log.action}{' '}
                        <span className="text-[#A9A297] font-normal font-mono-num">
                          ({log.targetResource})
                        </span>
                      </div>
                      <div className="text-[11px] text-[#A9A297] mt-0.5 leading-relaxed">
                        {log.details}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-mono-num text-[10px] shrink-0 ${
                        log.result === 'success'
                          ? 'bg-emerald-950/60 text-emerald-300'
                          : log.result === 'pending_approval'
                            ? 'bg-amber-950/60 text-amber-300'
                            : 'bg-red-950/60 text-red-300'
                      }`}
                    >
                      {log.result}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 04: CONTENT COPY STUDIO & PROMO VIDEO REEL RENDERER */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form onSubmit={onGenerateAiCopy} className="xl:col-span-6 atelier-panel p-6 space-y-4">
          <div className="space-y-1">
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
              04 · Creative Studio
            </div>
            <h3 className="font-display text-xl font-semibold text-[#F4EFE6]">
              AI Content, Photo Staging & Promo Reel Script Studio
            </h3>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <button
              type="button"
              onClick={() => setAiMode('copy')}
              className={`py-2.5 rounded-lg border transition-colors ${
                aiMode === 'copy'
                  ? 'bg-[#CE8B73] text-[#0B1211] border-[#CE8B73] font-semibold'
                  : 'bg-[#0B1211] border-[#F4EFE6]/15 text-[#A9A297] hover:text-[#F4EFE6]'
              }`}
            >
              Product Copy
            </button>
            <button
              type="button"
              onClick={() => setAiMode('image_prompt')}
              className={`py-2.5 rounded-lg border transition-colors ${
                aiMode === 'image_prompt'
                  ? 'bg-[#CE8B73] text-[#0B1211] border-[#CE8B73] font-semibold'
                  : 'bg-[#0B1211] border-[#F4EFE6]/15 text-[#A9A297] hover:text-[#F4EFE6]'
              }`}
            >
              Photo Staging
            </button>
            <button
              type="button"
              onClick={() => setAiMode('promo_video_script')}
              className={`py-2.5 rounded-lg border transition-colors ${
                aiMode === 'promo_video_script'
                  ? 'bg-[#CE8B73] text-[#0B1211] border-[#CE8B73] font-semibold'
                  : 'bg-[#0B1211] border-[#F4EFE6]/15 text-[#A9A297] hover:text-[#F4EFE6]'
              }`}
            >
              Promo Script
            </button>
          </div>
          <input
            value={aiTopic}
            onChange={(e) => setAiTopic(e.target.value)}
            placeholder="e.g. Emerald Velvet Three-Piece Eid Launch"
            className="atelier-input"
          />
          <button
            type="submit"
            disabled={aiBusy || !aiTopic.trim()}
            className="atelier-btn-primary px-5 py-2.5 text-xs disabled:opacity-50"
          >
            {aiBusy ? 'Generating...' : 'Generate Copy / Script'}
          </button>
          {aiOutput && (
            <pre className="p-4 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 text-xs text-[#F4EFE6] whitespace-pre-wrap leading-relaxed max-h-56 overflow-y-auto font-sans-ui">
              {aiOutput}
            </pre>
          )}
        </form>

        <div className="xl:col-span-6 atelier-panel p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4EFE6]/10 pb-3">
            <h3 className="font-display text-lg font-semibold text-[#F4EFE6] flex items-center gap-2">
              <Film className="w-4 h-4 text-[#CE8B73]" />
              <span>Promotional Video Reel Generator</span>
            </h3>
            {products[0] && (
              <button
                type="button"
                disabled={renderingReel}
                onClick={() => onRenderPromoReel(products[0])}
                className="atelier-btn-secondary px-4 py-2 text-xs border-[#CE8B73]/55 hover:bg-[#CE8B73]/15 disabled:opacity-40"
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
                className="w-full rounded-lg border border-[#F4EFE6]/15"
              />
              <a
                href={videoUrl}
                download="fuglu-promo-reel.webm"
                className="inline-block text-xs text-[#CE8B73] hover:text-[#DF9E87] underline"
              >
                Download Promo Reel (.webm)
              </a>
            </div>
          ) : (
            <p className="text-xs text-[#A9A297] leading-relaxed">
              Generate a client-side Ken Burns motion reel (.webm) from your featured product imagery
              for Facebook and Instagram campaigns.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
