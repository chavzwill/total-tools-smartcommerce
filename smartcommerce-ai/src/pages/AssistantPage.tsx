import { Bot, PackageSearch, Send, Sparkles, Wrench } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import Container from "../components/shared/Container";
import mascot from "../assets/brand/mascot-illustrated.jpeg";
import {
  getAdvisorResponse,
  type AdvisorProductAvailability,
  type AdvisorUiResult,
} from "../lib/advisor";
import { routeHref } from "../lib/router";
import { getShoppingBranch, isShoppingBranch, setShoppingBranch, SHOPPING_BRANCH_CHANGED_EVENT } from "../lib/shoppingBranch";
import { createLatestTask } from "../lib/latestTask";
import { retailPrice } from "../server/commerce/quotePricing";
import type { CommerceProduct } from "../platform";
import type { AssistantConversationTurn, AssistantRecommendationEvidence } from "../backend";

const prompts = [
  "I need a generator for my farm.",
  "I need an excavator tomorrow.",
  "My pressure washer stopped working.",
  "I have a picture of a fitting I need.",
];

type Props = {
  initialPrompt?: string;
  onAdd: (id: string, quantity?: number) => void;
};

function productImage(product: CommerceProduct) {
  return [...(product.images || [])].sort((a, b) => (a.position || 0) - (b.position || 0))[0]?.url;
}

function formatMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-JM", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString("en-JM")}`;
  }
}

function productPrice(product: CommerceProduct) {
  const pricing = retailPrice(product);
  return pricing ? formatMoney(pricing.amount, pricing.currency) : "Price not verified";
}

function rentalRateFacts(rental: AdvisorUiResult["rentals"][number]) {
  const ratePlan = (rental.ratePlans || []).find((plan) =>
    [plan.dailyRate, plan.weeklyRate, plan.monthlyRate].some((value) => typeof value === "number" && Number.isFinite(value)),
  );
  if (!ratePlan) return [];
  const currency = ratePlan.currency || "JMD";
  return [
    ["Daily", ratePlan.dailyRate],
    ["Weekly", ratePlan.weeklyRate],
    ["Monthly", ratePlan.monthlyRate],
  ].flatMap(([label, value]) =>
    typeof value === "number" && Number.isFinite(value)
      ? [{ label: String(label), value: formatMoney(value, currency) }]
      : [],
  );
}

function readinessLabel(readiness: "needs_input" | "ready_to_continue" | "verification_required") {
  if (readiness === "verification_required") return "Ready for provider verification";
  if (readiness === "ready_to_continue") return "Ready to continue";
  return "More information needed";
}

function evidenceFor(
  evidence: AssistantRecommendationEvidence[] | undefined,
  entityType: "product" | "rental",
  entityId: string,
) {
  return evidence?.find((item) => item.entityType === entityType && String(item.entityId) === entityId);
}

function RecommendationEvidence({ evidence }: { evidence?: AssistantRecommendationEvidence }) {
  if (!evidence || (!evidence.fitReasons.length && !evidence.cautions.length)) return null;
  return (
    <div className="sc-assistant-evidence">
      {evidence.fitReasons.length ? (
        <div>
          <span>Why it fits</span>
          <ul>{evidence.fitReasons.slice(0, 2).map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      ) : null}
      {evidence.cautions[0] ? <p><strong>Verify:</strong> {evidence.cautions[0]}</p> : null}
    </div>
  );
}

function formatAvailabilityDate(value: string | undefined) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return undefined;
  return new Intl.DateTimeFormat("en-JM", { dateStyle: "medium" }).format(date);
}

function availabilitySummary(snapshot?: AdvisorProductAvailability) {
  if (!snapshot) return undefined;
  const branch = snapshot.branchName || "Selected branch";

  if (snapshot.lookupStatus === "unavailable") {
    return {
      title: `${branch}: availability not confirmed`,
      detail: "The provider inventory lookup did not complete. This is not an out-of-stock result.",
    };
  }

  const record = snapshot.records.find((item) => String(item.branchId || "") === snapshot.branchId);
  if (!record) {
    return {
      title: `${branch}: no inventory status returned`,
      detail: "The provider returned no branch inventory record for this item.",
    };
  }

  const preview = record.metadata?.liveVerified === false || record.metadata?.source === "preview_catalogue";
  if (preview || record.status === "unknown") {
    return {
      title: `${branch}: live stock not verified`,
      detail: "The catalogue match is available for evaluation, but live branch inventory still needs provider confirmation.",
    };
  }

  const available = typeof record.quantityAvailable === "number" && Number.isFinite(record.quantityAvailable)
    ? `${record.quantityAvailable} provider-listed available`
    : undefined;
  const nextAvailable = formatAvailabilityDate(record.nextAvailableAt);

  if (record.status === "in_stock") {
    return {
      title: `${branch}: provider status in stock`,
      detail: [available, "Final fulfillment is still confirmed at checkout or reservation."].filter(Boolean).join(" · "),
    };
  }
  if (record.status === "low_stock") {
    return {
      title: `${branch}: provider status low stock`,
      detail: [available, "Recheck before relying on pickup or delivery."].filter(Boolean).join(" · "),
    };
  }
  if (record.status === "out_of_stock") {
    return {
      title: `${branch}: provider status out of stock`,
      detail: nextAvailable ? `Next provider-listed availability: ${nextAvailable}.` : "Try another branch or ask SmartCommerce for an alternative.",
    };
  }
  if (record.status === "backordered" || record.status === "reserved") {
    return {
      title: `${branch}: ${record.status === "backordered" ? "backordered" : "currently reserved"}`,
      detail: nextAvailable ? `Next provider-listed availability: ${nextAvailable}.` : "Exact availability needs provider confirmation.",
    };
  }

  return {
    title: `${branch}: provider status ${String(record.status).replace(/_/g, " ")}`,
    detail: "Final availability still needs provider confirmation.",
  };
}

function providerConfirmedOutOfStock(snapshot?: AdvisorProductAvailability) {
  if (!snapshot || snapshot.lookupStatus !== "confirmed") return false;
  const record = snapshot.records.find((item) => String(item.branchId || "") === snapshot.branchId);
  if (!record) return false;
  if (record.metadata?.liveVerified === false || record.metadata?.source === "preview_catalogue") return false;
  return record.status === "out_of_stock";
}

function ProductAvailability({
  snapshot,
  onSwitchBranch,
}: {
  snapshot?: AdvisorProductAvailability;
  onSwitchBranch: (branchName: string) => void;
}) {
  const summary = availabilitySummary(snapshot);
  if (!summary) return null;
  const alternatives = (snapshot?.alternatives || []).slice(0, 2);

  return (
    <div className="sc-assistant-evidence sc-assistant-availability">
      <div>
        <span>Branch availability</span>
        <strong>{summary.title}</strong>
      </div>
      <p>{summary.detail}</p>
      {alternatives.length ? (
        <div className="sc-assistant-availability__alternatives sc-assistant-product__actions">
          {alternatives.map((item) => {
            const quantity = typeof item.quantityAvailable === "number" && Number.isFinite(item.quantityAvailable)
              ? ` · ${item.quantityAvailable} provider-listed available`
              : "";
            return (
              <button type="button" key={item.branchId} onClick={() => onSwitchBranch(item.branchName)}>
                Switch to {item.branchName} · {item.status.replace(/_/g, " ")}{quantity}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default function AssistantPage({ initialPrompt = "", onAdd }: Props) {
  const [prompt, setPrompt] = useState(initialPrompt || "");
  const [response, setResponse] = useState<AdvisorUiResult | null>(null);
  const [history, setHistory] = useState<AssistantConversationTurn[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");

  const latest = useRef(createLatestTask());
  const historyRef = useRef<AssistantConversationTurn[]>([]);
  const lastTask = useRef<{ text: string; context: AssistantConversationTurn[] } | null>(null);
  const handledInitial = useRef<string | undefined>(undefined);
  const [branch, setBranch] = useState(() => getShoppingBranch());

  const submitPrompt = useCallback(async (nextPrompt: string, context = historyRef.current.slice(-6)) => {
    const clean = nextPrompt.trim();
    if (!clean) return;
    const isCurrent = latest.current.begin();
    lastTask.current = { text: clean, context };
    setStatus("loading");
    setError("");
    setResponse(null);
    try {
      const result = await getAdvisorResponse(clean, context);
      if (!isCurrent()) return;
      if (!result.success) {
        setStatus("error");
        setError(result.error.message);
        return;
      }
      const next = [
        ...context,
        { role: "user", content: clean },
        { role: "assistant", content: result.data.summary },
      ].slice(-6) as AssistantConversationTurn[];
      historyRef.current = next;
      setHistory(next);
      setStatus("idle");
      setResponse(result.data);
    } catch {
      if (!isCurrent()) return;
      setStatus("error");
      setError("The connected provider could not complete the request. Try again.");
    }
  }, []);

  const resetConversation = () => {
    latest.current.invalidate();
    lastTask.current = null;
    setPrompt("");
    historyRef.current = [];
    setHistory([]);
    setResponse(null);
    setError("");
    setStatus("idle");
  };

  const switchBranchAndRefresh = (branchName: string) => {
    if (!isShoppingBranch(branchName) || branchName === "Online") return;
    setShoppingBranch(branchName);
  };

  useEffect(() => {
    const refresh = (event: Event) => {
      const next = (event as CustomEvent<{ branch?: unknown }>).detail?.branch;
      if (!isShoppingBranch(next)) return;
      setBranch(next);
      const task = lastTask.current;
      if (task) void submitPrompt(task.text, task.context);
    };
    window.addEventListener(SHOPPING_BRANCH_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(SHOPPING_BRANCH_CHANGED_EVENT, refresh);
  }, [submitPrompt]);

  useEffect(() => {
    if (initialPrompt === handledInitial.current) return;
    handledInitial.current = initialPrompt;
    if (!initialPrompt.trim()) return;
    setPrompt(initialPrompt);
    historyRef.current = [];
    setHistory([]);
    void submitPrompt(initialPrompt, []);
  }, [initialPrompt, submitPrompt]);

  return (
    <div className="demo-page sc-assistant-next">
      <section className="sc-assistant-next__hero">
        <Container>
          <span><Sparkles size={15} /> SmartCommerce AI</span>
          <h1>Tell us the job. Get a useful next move.</h1>
          <p>Ask in normal language. Recommendations are limited to products, rentals and actions returned by the connected SmartCommerce provider.</p>
        </Container>
      </section>

      <Container size="wide" className="sc-assistant-next__layout">
        <aside className="sc-assistant-next__guide">
          <img src={mascot} alt="Total Tools SmartCommerce assistant" />
          <div>
            <span>Try asking</span>
            <h2>You do not need to know the product name.</h2>
            <p>Describe the job, the problem, the size, the power requirement, or what you are trying to achieve.</p>
          </div>
          <div className="sc-assistant-next__prompts">
            {prompts.map((item) => (
              <button type="button" key={item} onClick={() => {
                setPrompt(item);
                historyRef.current = [];
                setHistory([]);
                void submitPrompt(item, []);
              }}>{item}</button>
            ))}
          </div>
          <a className="sc-assistant-next__photo" href={routeHref("/product-match")}><PackageSearch size={17} /> Identify something from a photo</a>
        </aside>

        <section className="sc-assistant-next__workspace">
          <form
            className="sc-assistant-next__composer"
            onSubmit={(event) => {
              event.preventDefault();
              void submitPrompt(prompt);
            }}
          >
            <div className="sc-task-heading"><label htmlFor="smartcommerce-assistant-input">What are you trying to do?</label><button type="button" onClick={resetConversation}>New task</button></div>
            <div>
              <input
                id="smartcommerce-assistant-input"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Eg. I need a generator for a 3 bedroom house"
                maxLength={2200}
              />
              <button disabled={status === "loading" || !prompt.trim()}>
                <Send size={18} /> {status === "loading" ? "Working…" : "Ask"}
              </button>
            </div>
          </form>

          <div className="sc-task-context" aria-live="polite"><span>Shopping from <strong>{branch}</strong></span>{lastTask.current && <span>Current request: {lastTask.current.text}</span>}</div>
          {history.length > 2 ? <details className="sc-task-history"><summary>Previous context</summary><ol>{history.slice(0, -2).filter((turn) => turn.role === "user").map((turn, index) => <li key={index}>{turn.content}</li>)}</ol></details> : null}
          <article className={`sc-assistant-next__answer ${status === "error" ? "is-error" : ""}`} aria-live="polite">
            <header><Bot size={21} /><span>{status === "loading" ? "Checking connected options" : "SmartCommerce recommendation"}</span></header>
            {status === "loading" ? <div className="sc-assistant-next__loading"><span /><span /><span /></div> : null}
            {status === "error" ? <><h2>SmartCommerce could not complete that request.</h2><p>{error}</p><button type="button" onClick={() => { const task = lastTask.current; if (task) void submitPrompt(task.text, task.context); }}>Try again</button></> : null}
            {status !== "error" && status !== "loading" ? (
              response ? <><h2>{response.summary}</h2>{!response.products.length && !response.rentals.length ? <p>No connected product or rental result was returned. Try adding a specification, size, use case, or date.</p> : null}</> : <><h2>Start with the job, not the catalogue.</h2><p>SmartCommerce will return actionable connected options here instead of a generic text-only answer.</p></>
            ) : null}
          </article>

          {response?.workflowHandoff ? (
            <section className="sc-assistant-next__followups" aria-label="Continue in the connected workflow">
              <span>{readinessLabel(response.workflowHandoff.readiness)}</span>
              <p>
                SmartCommerce will carry forward the grounded context, but it will not submit anything without the required customer details.
              </p>
              {response.workflowHandoff.knownFields.length ? (
                <p><strong>Already known:</strong> {response.workflowHandoff.knownFields.join(", ")}.</p>
              ) : null}
              {response.workflowHandoff.missingFields.length ? (
                <p><strong>Still required:</strong> {response.workflowHandoff.missingFields.join(", ")}.</p>
              ) : null}
              {response.workflowHandoff.verificationNote ? (
                <p>{response.workflowHandoff.verificationNote}</p>
              ) : null}
              <div>
                <a href={routeHref(response.workflowHandoff.href)}>{response.workflowHandoff.label}</a>
              </div>
            </section>
          ) : null}

          {response?.products.length ? (
            <section className="sc-assistant-next__results" aria-labelledby="assistant-products-title">
              <div className="sc-assistant-next__section-heading"><div><span>Products</span><h2 id="assistant-products-title">Options you can act on now</h2></div><a href={routeHref("/products")}>Browse all products</a></div>
              <div className="sc-assistant-next__product-grid">
                {response.products.map((product) => {
                  const evidence = evidenceFor(response.recommendationEvidence, "product", String(product.id));
                  const availability = response.productAvailability[String(product.id)];
                  const outOfStockAtSelectedBranch = providerConfirmedOutOfStock(availability);
                  return (
                    <article key={product.id} className="sc-assistant-product">
                      <a href={routeHref(`/product/${product.id}`)} className="sc-assistant-product__image">{productImage(product) ? <img src={productImage(product)} alt={product.name} /> : <PackageSearch size={30} aria-hidden="true" />}</a>
                      <div>
                        <span>{product.brand || product.sku || "Connected catalogue"}</span>
                        <a href={routeHref(`/product/${product.id}`)}><h3>{product.name}</h3></a>
                        <strong>{productPrice(product)}</strong>
                        <ProductAvailability snapshot={availability} onSwitchBranch={switchBranchAndRefresh} />
                        <RecommendationEvidence evidence={evidence} />
                        <div className="sc-assistant-product__actions">
                          {product.purchasable && retailPrice(product, true) ? (
                            outOfStockAtSelectedBranch
                              ? <button type="button" disabled>Out of stock at {availability?.branchName || "selected branch"}</button>
                              : <button type="button" onClick={() => onAdd(String(product.id), 1)}>Add to cart</button>
                          ) : null}
                          <a href={routeHref(`/product/${product.id}`)}>View details</a>
                          {product.rentable ? <a href={routeHref(`/rentals?q=${encodeURIComponent(product.name)}`)}>Find rental option</a> : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {response?.rentals.length ? (
            <section className="sc-assistant-next__results" aria-labelledby="assistant-rentals-title">
              <div className="sc-assistant-next__section-heading"><div><span>Rentals</span><h2 id="assistant-rentals-title">Equipment that matches the request</h2></div><a href={routeHref("/rentals")}>Browse rental fleet</a></div>
              <div className="sc-assistant-next__rental-grid">
                {response.rentals.map((rental) => {
                  const evidence = evidenceFor(response.recommendationEvidence, "rental", String(rental.id));
                  const rates = rentalRateFacts(rental);
                  return (
                    <article key={rental.id} className="sc-assistant-rental">
                      <Wrench size={20} aria-hidden="true" />
                      <div>
                        <span>Rental option</span>
                        <h3>{rental.name || rental.id}</h3>
                        {rates.length ? (
                          <div className="sc-assistant-rental__rates" aria-label="Provider rental rates">
                            {rates.map((rate) => <div key={rate.label}><span>{rate.label}</span><strong>{rate.value}</strong></div>)}
                          </div>
                        ) : null}
                        <RecommendationEvidence evidence={evidence} />
                      </div>
                      <a href={routeHref(`/rental/${rental.id}`)}>Check dates & availability</a>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {response?.nextActions.length ? (
            <section className="sc-assistant-next__followups" aria-label="Suggested follow-up questions">
              <span>Keep going</span>
              <div>{response.nextActions.map((next) => <button type="button" key={next} onClick={() => { setPrompt(next); void submitPrompt(next); }}>{next}</button>)}</div>
            </section>
          ) : null}
        </section>
      </Container>
    </div>
  );
}