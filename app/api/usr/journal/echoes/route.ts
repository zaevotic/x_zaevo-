import { NextRequest, NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { journalEchoes, journalReactions } from "@/lib/schema";
import { and, asc, eq, sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

let areEchoTablesReady = false;

async function ensureEchoesTables() {
  if (areEchoTablesReady) return;
  await Promise.all([
    db.run(sql`
      CREATE TABLE IF NOT EXISTS journal_echoes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_slug TEXT NOT NULL,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        provider TEXT NOT NULL,
        image_url TEXT,
        content TEXT NOT NULL,
        reaction TEXT,
        created_at TEXT NOT NULL
      )
    `),
    db.run(sql`
      CREATE TABLE IF NOT EXISTS journal_reactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_slug TEXT NOT NULL,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(post_slug, user_id)
      )
    `),
  ]);
  areEchoTablesReady = true;
}

async function resolveUserId(): Promise<string | null> {
  try {
    const session = await auth();
    if (session.userId) return session.userId;
  } catch {
    // Fallback to currentUser below
  }
  try {
    const user = await currentUser();
    return user?.id ?? null;
  } catch {
    return null;
  }
}

async function toggleUpvote(postSlug: string, userId: string) {
  await ensureEchoesTables();

  const existing = await db
    .select()
    .from(journalReactions)
    .where(
      and(
        eq(journalReactions.postSlug, postSlug),
        eq(journalReactions.userId, userId),
      ),
    );

  let hasUpvoted = false;
  if (existing.length > 0) {
    await db
      .delete(journalReactions)
      .where(
        and(
          eq(journalReactions.postSlug, postSlug),
          eq(journalReactions.userId, userId),
        ),
      );
    hasUpvoted = false;
  } else {
    await db.insert(journalReactions).values({
      postSlug,
      userId,
      createdAt: new Date().toISOString(),
    });
    hasUpvoted = true;
  }

  const reactionRows = await db
    .select()
    .from(journalReactions)
    .where(eq(journalReactions.postSlug, postSlug));

  return {
    ok: true,
    upvotes: reactionRows.length,
    hasUpvoted,
  };
}

function resolveProvider(user: {
  externalAccounts?: Array<{ provider?: string }>;
}): string {
  const accounts = user.externalAccounts ?? [];
  for (const acc of accounts) {
    const p = String(acc.provider || "").toLowerCase();
    if (p.includes("github")) return "github";
    if (p.includes("discord")) return "discord";
    if (p.includes("google")) return "google";
  }
  return "clerk";
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get("slug")?.trim();

    if (!slug) {
      return NextResponse.json(
        {
          error: "post slug is required",
          echoes: [],
          upvotes: 0,
          hasUpvoted: false,
          total: 0,
        },
        { status: 400 },
      );
    }

    await ensureEchoesTables();

    const userId = await resolveUserId();

    const [rows, reactionRows] = await Promise.all([
      db
        .select()
        .from(journalEchoes)
        .where(eq(journalEchoes.postSlug, slug))
        .orderBy(asc(journalEchoes.createdAt)),
      db
        .select()
        .from(journalReactions)
        .where(eq(journalReactions.postSlug, slug)),
    ]);

    return NextResponse.json({
      echoes: rows,
      upvotes: reactionRows.length,
      hasUpvoted: Boolean(
        userId && reactionRows.some((r) => r.userId === userId),
      ),
      total: rows.length,
    });
  } catch (err) {
    console.error("[Echoes] GET failed:", err);
    return NextResponse.json(
      {
        error: "Failed to load echoes",
        detail: String(err),
        echoes: [],
        upvotes: 0,
        hasUpvoted: false,
        total: 0,
      },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const postSlug = String(body.postSlug ?? "").trim();

    if (body.action === "toggle-upvote") {
      const userId = await resolveUserId();
      if (!userId) {
        return NextResponse.json(
          { error: "Authentication required to upvote" },
          { status: 401 },
        );
      }

      if (!postSlug) {
        return NextResponse.json(
          { error: "Target post slug is required" },
          { status: 400 },
        );
      }

      const result = await toggleUpvote(postSlug, userId);
      return NextResponse.json(result);
    }

    const user = await currentUser();
    if (!user) {
      return NextResponse.json(
        { error: "Authentication required to transmit an echo" },
        { status: 401 },
      );
    }

    const content = String(body.content ?? "").trim().slice(0, 280);

    if (!postSlug) {
      return NextResponse.json(
        { error: "Target post slug is required" },
        { status: 400 },
      );
    }

    if (!content) {
      return NextResponse.json(
        { error: "Echo must contain a message" },
        { status: 400 },
      );
    }

    await ensureEchoesTables();

    const provider = resolveProvider(user);
    const username =
      user.username ||
      [user.firstName, user.lastName].filter(Boolean).join(" ") ||
      user.emailAddresses?.[0]?.emailAddress?.split("@")[0] ||
      "operator";
    const imageUrl = user.imageUrl ?? null;
    const createdAt = new Date().toISOString();

    const result = await db
      .insert(journalEchoes)
      .values({
        postSlug,
        userId: user.id,
        username,
        provider,
        imageUrl,
        content,
        reaction: null,
        createdAt,
      })
      .returning();

    return NextResponse.json({
      ok: true,
      echo: result[0],
    });
  } catch (err) {
    console.error("[Echoes] POST failed:", err);
    return NextResponse.json(
      { error: "Failed to save echo", detail: String(err) },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const userId = await resolveUserId();
    if (!userId) {
      return NextResponse.json(
        { error: "Authentication required to upvote" },
        { status: 401 },
      );
    }

    const body = await req.json();
    const postSlug = String(body.postSlug ?? "").trim();
    if (!postSlug) {
      return NextResponse.json(
        { error: "Target post slug is required" },
        { status: 400 },
      );
    }

    const result = await toggleUpvote(postSlug, userId);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[Echoes] PATCH failed:", err);
    return NextResponse.json(
      { error: "Failed to toggle upvote", detail: String(err) },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const userId = await resolveUserId();
    if (!userId) {
      return NextResponse.json(
        { error: "Authentication required to delete echo" },
        { status: 401 },
      );
    }

    const { searchParams } = new URL(req.url);
    const id = Number(searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json(
        { error: "Valid echo id is required" },
        { status: 400 },
      );
    }

    await ensureEchoesTables();

    const existing = await db
      .select()
      .from(journalEchoes)
      .where(eq(journalEchoes.id, id));

    if (existing.length === 0) {
      return NextResponse.json({ error: "Echo not found" }, { status: 404 });
    }

    if (existing[0].userId !== userId) {
      const user = await currentUser();
      const role = (user?.publicMetadata as { role?: string } | undefined)
        ?.role;
      if (role !== "admin") {
        return NextResponse.json(
          { error: "You can only delete your own echoes" },
          { status: 403 },
        );
      }
    }

    await db.delete(journalEchoes).where(eq(journalEchoes.id, id));

    return NextResponse.json({
      ok: true,
      deletedId: id,
    });
  } catch (err) {
    console.error("[Echoes] DELETE failed:", err);
    return NextResponse.json(
      { error: "Failed to delete echo", detail: String(err) },
      { status: 500 },
    );
  }
}

