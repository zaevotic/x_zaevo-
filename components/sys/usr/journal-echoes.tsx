"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth, useUser, SignInButton } from "@clerk/nextjs";
import { Dagger } from "@/components/ui/Panel";
import { ArrowUp, Send, CornerDownLeft, Trash2 } from "lucide-react";

interface Echo {
  id: number;
  postSlug: string;
  userId: string;
  username: string;
  provider: string;
  imageUrl?: string | null;
  content: string;
  createdAt: string;
}

interface EchoesResponse {
  echoes: Echo[];
  upvotes: number;
  hasUpvoted: boolean;
  total: number;
}

interface Props {
  postSlug: string;
}

export default function JournalEchoes({ postSlug }: Props) {
  const { user, isLoaded, isSignedIn } = useUser();
  const { getToken } = useAuth();
  const [echoes, setEchoes] = useState<Echo[]>([]);
  const [upvotes, setUpvotes] = useState(0);
  const [hasUpvoted, setHasUpvoted] = useState(false);
  const [togglingUpvote, setTogglingUpvote] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isAdmin =
    (user?.publicMetadata as { role?: string } | undefined)?.role === "admin";

  const showStatus = useCallback((msg: string | null, durationMs = 3000) => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    setStatusMessage(msg);
    if (msg && durationMs > 0) {
      statusTimerRef.current = setTimeout(() => {
        setStatusMessage(null);
        statusTimerRef.current = null;
      }, durationMs);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const authedFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const makeHeaders = (token: string | null) => {
        const headers = new Headers(init?.headers);
        if (token) {
          headers.set("Authorization", `Bearer ${token}`);
        }
        return headers;
      };

      let token = isSignedIn ? await getToken() : null;
      let res = await fetch(url, { ...init, headers: makeHeaders(token) });
      if (res.status === 401 && isSignedIn) {
        token = await getToken({ skipCache: true });
        res = await fetch(url, { ...init, headers: makeHeaders(token) });
      }
      return res;
    },
    [isSignedIn, getToken],
  );

  const fetchEchoes = useCallback(async () => {
    if (!postSlug) return;
    try {
      const res = await authedFetch(
        `/api/usr/journal/echoes?slug=${encodeURIComponent(postSlug)}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const data: EchoesResponse = await res.json();
        setEchoes(data.echoes || []);
        setUpvotes(typeof data.upvotes === "number" ? data.upvotes : 0);
        setHasUpvoted(Boolean(data.hasUpvoted));
      }
    } catch (err) {
      console.error("Failed to fetch echoes", err);
    } finally {
      setLoading(false);
    }
  }, [postSlug, authedFetch]);

  useEffect(() => {
    let ignore = false;

    async function load() {
      if (!postSlug || !isLoaded) return;
      try {
        const res = await authedFetch(
          `/api/usr/journal/echoes?slug=${encodeURIComponent(postSlug)}`,
          { cache: "no-store" },
        );
        if (!ignore && res.ok) {
          const data: EchoesResponse = await res.json();
          setEchoes(data.echoes || []);
          setUpvotes(typeof data.upvotes === "number" ? data.upvotes : 0);
          setHasUpvoted(Boolean(data.hasUpvoted));
        }
      } catch (err) {
        if (!ignore) {
          console.error("Failed to fetch echoes", err);
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      ignore = true;
    };
  }, [postSlug, isLoaded, authedFetch]);

  const handleToggleUpvote = async () => {
    if (!isLoaded || !isSignedIn || togglingUpvote) return;

    const prevUpvoted = hasUpvoted;
    const prevCount = upvotes;
    const nextUpvoted = !prevUpvoted;
    const nextCount = Math.max(0, prevCount + (nextUpvoted ? 1 : -1));

    setHasUpvoted(nextUpvoted);
    setUpvotes(nextCount);
    setTogglingUpvote(true);
    showStatus(null);

    try {
      const res = await authedFetch("/api/usr/journal/echoes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle-upvote", postSlug }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (typeof data.upvotes === "number") {
          setUpvotes(data.upvotes);
        }
        if (typeof data.hasUpvoted === "boolean") {
          setHasUpvoted(data.hasUpvoted);
        }
      } else {
        setHasUpvoted(prevUpvoted);
        setUpvotes(prevCount);
        const errMsg = data?.error || `ack failed (${res.status})`;
        console.error("Failed to toggle upvote:", errMsg, data);
        showStatus(`ERR: ${errMsg}`, 4000);
      }
    } catch (err) {
      setHasUpvoted(prevUpvoted);
      setUpvotes(prevCount);
      console.error("Failed to toggle upvote:", err);
      showStatus("ERR: network error while toggling ack", 4000);
    } finally {
      setTogglingUpvote(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isSignedIn || submitting) return;

    const trimmed = message.trim();
    if (!trimmed) {
      showStatus("ERR: enter a message to transmit", 3000);
      return;
    }

    setSubmitting(true);
    showStatus(null);

    try {
      const res = await authedFetch("/api/usr/journal/echoes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postSlug,
          content: trimmed,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to transmit echo");
      }

      setMessage("");
      showStatus("OK: echo transmitted to node", 3000);
      await fetchEchoes();
    } catch (err: unknown) {
      showStatus(
        `ERR: ${err instanceof Error ? err.message : "transmit failed"}`,
        4000,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEcho = async (echoId: number) => {
    if (!isSignedIn || deletingId !== null) return;

    setDeletingId(echoId);
    showStatus(null);

    try {
      const res = await authedFetch(
        `/api/usr/journal/echoes?id=${echoId}`,
        { method: "DELETE" },
      );

      if (res.ok) {
        setEchoes((prev) => prev.filter((e) => e.id !== echoId));
        showStatus("OK: echo deleted", 2500);
      } else {
        const errData = await res.json().catch(() => ({}));
        const errMsg = errData?.error || `delete failed (${res.status})`;
        console.error("Failed to delete echo:", errMsg, errData);
        showStatus(`ERR: ${errMsg}`, 4000);
      }
    } catch (err) {
      console.error("Failed to delete echo:", err);
      showStatus("ERR: network error while deleting echo", 4000);
    } finally {
      setDeletingId(null);
    }
  };

  const username =
    user?.username ||
    [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
    user?.emailAddresses?.[0]?.emailAddress?.split("@")[0] ||
    "operator";

  const provider = (() => {
    const accs = user?.externalAccounts ?? [];
    for (const a of accs) {
      const p = String(a.provider || "").toLowerCase();
      if (p.includes("github")) return "github";
      if (p.includes("discord")) return "discord";
      if (p.includes("google")) return "google";
    }
    return "clerk";
  })();

  const formatTimestamp = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toISOString().slice(0, 16).replace("T", " ");
    } catch {
      return iso.slice(0, 16);
    }
  };

  const upvoteButton = (
    <button
      type="button"
      onClick={isLoaded && isSignedIn ? handleToggleUpvote : undefined}
      disabled={!isLoaded || (isSignedIn && togglingUpvote)}
      aria-pressed={hasUpvoted}
      aria-label="Toggle upvote"
      className={`px-[8px] py-[2px] border text-[10px] tracking-[0.6px] uppercase cursor-pointer transition-colors flex items-center gap-[5px] select-none hover:border-[var(--red-dim)] hover:text-[var(--text)] ${
        !isLoaded ? "opacity-60" : ""
      }`}
      style={
        hasUpvoted
          ? {
              borderColor: "var(--red)",
              background: "var(--red-mute)",
              color: "var(--red-ember)",
            }
          : {
              borderColor: "var(--border2)",
              background: "var(--bg1)",
              color: "var(--text2)",
            }
      }
    >
      <ArrowUp size={11} strokeWidth={2.2} />
      <span>ack</span>
      <span style={{ color: hasUpvoted ? "var(--red)" : "var(--text3)" }}>·</span>
      <span className="tabular-nums font-bold">{upvotes}</span>
    </button>
  );

  return (
    <div
      className="mt-[40px] pt-[24px] border-t flex flex-col gap-[16px]"
      style={{
        borderColor: "var(--border)",
        fontFamily: "var(--mono)",
      }}
    >
      {/* Header bar */}
      <div className="flex items-center justify-between flex-wrap gap-[8px]">
        <div className="flex items-center gap-[6px] text-[11px]">
          <Dagger />
          <span style={{ color: "var(--text3)" }}>~/</span>
          <b style={{ color: "var(--text)", letterSpacing: "1px" }}>
            SIGNED_ECHOES
          </b>
          <span
            className="text-[10px] px-[6px] py-[1px] border"
            style={{
              borderColor: "var(--border2)",
              color: "var(--text3)",
              background: "var(--bg1)",
            }}
          >
            echoes.log
          </span>
        </div>
        <div className="flex items-center gap-[10px] flex-wrap">
          {statusMessage && (
            <span
              className="text-[10px] tracking-[0.4px]"
              style={{
                color: statusMessage.startsWith("ERR")
                  ? "var(--red-ember)"
                  : "var(--amber)",
              }}
            >
              {statusMessage}
            </span>
          )}
          <div className="text-[10px]" style={{ color: "var(--text3)" }}>
            {loading ? "syncing…" : `${echoes.length} transmits`}
          </div>
          {!isLoaded || isSignedIn ? (
            upvoteButton
          ) : (
            <SignInButton
              mode="modal"
              fallbackRedirectUrl={`/journal?entry=${postSlug}`}
            >
              {upvoteButton}
            </SignInButton>
          )}
        </div>
      </div>

      {/* Terminal Stream of Echoes */}
      {echoes.length > 0 && (
        <div
          className="border flex flex-col max-h-[300px] overflow-auto"
          style={{
            background: "var(--bg)",
            borderColor: "var(--border2)",
          }}
        >
          <div className="flex flex-col divide-y divide-[var(--border2)]">
            {echoes.map((echo) => {
              const canDelete = Boolean(
                isSignedIn && user && (echo.userId === user.id || isAdmin),
              );
              return (
                <div
                  key={echo.id}
                  className="px-[12px] py-[8px] text-[11px] leading-[1.6] flex items-start sm:items-center gap-[6px] hover:bg-[var(--bg1)] transition-colors"
                >
                  <div className="flex flex-col sm:flex-row sm:items-baseline gap-[6px] flex-1 min-w-0">
                    <div className="flex items-center gap-[6px] shrink-0">
                      <span
                        className="text-[9px]"
                        style={{ color: "var(--text3)" }}
                      >
                        [{formatTimestamp(echo.createdAt)}]
                      </span>
                      <span
                        className="font-bold"
                        style={{ color: "var(--red)" }}
                      >
                        {echo.username}
                      </span>
                      <span style={{ color: "var(--text3)" }}>
                        @{echo.provider}:~$
                      </span>
                    </div>

                    <div className="flex items-center gap-[6px] flex-wrap break-all flex-1">
                      <span style={{ color: "var(--text)" }}>
                        {echo.content}
                      </span>
                    </div>
                  </div>

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDeleteEcho(echo.id)}
                      disabled={deletingId === echo.id}
                      aria-label="Delete echo"
                      className="ml-auto shrink-0 p-[3px] border border-transparent text-[var(--text3)] hover:text-[var(--red-ember)] hover:border-[var(--red-dim)] transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive Input or Auth CTA */}
      <div
        className="border p-[10px]"
        style={{
          background: "var(--bg1)",
          borderColor: "var(--border)",
        }}
      >
        {!isLoaded ? (
          <div className="text-[11px]" style={{ color: "var(--text3)" }}>
            syncing credentials…
          </div>
        ) : isSignedIn ? (
          <form onSubmit={handleSubmit} className="flex flex-col gap-[8px]">
            <div className="flex items-center gap-[8px] flex-wrap">
              <span
                className="text-[11px] font-bold"
                style={{ color: "var(--red)" }}
              >
                {username}@{provider}:~$
              </span>
              <input
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={280}
                placeholder="transmit echo… (Enter to submit)"
                className="flex-1 min-w-[200px] bg-transparent border-0 outline-none text-[11px] placeholder:opacity-40"
                style={{
                  color: "var(--text)",
                  fontFamily: "var(--mono)",
                }}
              />
              <button
                type="submit"
                disabled={submitting}
                className="px-[10px] py-[4px] border text-[10px] tracking-[1px] uppercase font-bold cursor-pointer transition-colors hover:bg-[var(--red)] hover:text-white flex items-center gap-[4px] shrink-0"
                style={{
                  borderColor: "var(--border2)",
                  color: "var(--text)",
                  background: "var(--bg)",
                }}
              >
                {submitting ? (
                  "transmitting…"
                ) : (
                  <>
                    <span>TRANSMIT</span>
                    <Send size={10} />
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between flex-wrap gap-[8px]">
            <div className="flex items-center gap-[6px] text-[11px]">
              <span style={{ color: "var(--text3)" }}>
                guest@node:~$
              </span>
              <span style={{ color: "var(--text2)" }}>
                authentication required to append signed echo
              </span>
            </div>
            <SignInButton
              mode="modal"
              fallbackRedirectUrl={`/journal?entry=${postSlug}`}
            >
              <button
                type="button"
                className="px-[10px] py-[4px] border text-[10px] tracking-[1px] uppercase font-bold cursor-pointer transition-colors hover:bg-[var(--red)] hover:text-white flex items-center gap-[4px]"
                style={{
                  borderColor: "var(--red)",
                  color: "var(--red-ember)",
                  background: "var(--red-mute)",
                }}
              >
                <span>[SIGN IN WITH CLERK]</span>
                <CornerDownLeft size={10} />
              </button>
            </SignInButton>
          </div>
        )}
      </div>
    </div>
  );
}
