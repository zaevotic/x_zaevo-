---
title: "Migrating to Niri: An Infinite Scrollable Tiling Compositor"
date: "2026-12-18"
tags: ["linux", "arch", "wayland", "niri", "ricing"]
draft: false
excerpt: "Why I traded conventional manual tiling window managers for an endless horizontal ribbon of workspaces on Arch Linux."
callout: "Niri organizes windows in an infinite horizontal strip. Instead of squeezing 5 terminals into a tiny grid, each window keeps its full geometric proportion while you scroll seamlessly across."
---

## Why Ditch Conventional Tiling?

Traditional dynamic and manual tiling window managers (i3, swayfx, and Hyprland) share a fundamental constraint: **your screen area is a fixed zero-sum game**. The moment you open anymore than 4 items on the desktop, the windows split into unreadable slits that is super annoying if you're trying to multitask.

```
Conventional Tiling (Zero-sum screen space):
┌────────────┬────────────┬────────────┐
│ Terminal 1 │ Terminal 2 │ Terminal 3 │ (Width squeezed to 40 cols)
├────────────┼────────────┴────────────┤
│ Neovim     │ Browser                 │
└────────────┴─────────────────────────┘
```

Niri rethinks window management completely around the concept of a **scrollable tiling ribbon** inspired by paper scrolls. Rather than constraining windows to fixed screen bounds:

- Windows are arranged in **columns along an infinite horizontal strip**.
- Each window or column preserves its natural width (e.g. 80 columns or 120 columns).
- Focused windows smoothly scroll into view with touchpad gestures or keyboard chords.

```
Niri Scrollable Ribbon:
... ─── [Col 1: Neovim] ─── [Col 2: Fastfetch + TTY] ─── [Col 3: Browser] ─── ...
               ▲
       [ Viewport Frame ]
```

> Imagine this as a dynamic 2D array that spreads across an infinitely spanning area, is way cooler than what the conventional tiling gives you out of the box both in theory and practically.

## The Architecture on Arch Linux

Niri is written in Rust on top of `smithay` and drives displays directly through DRM and atomic KMS. On Arch Linux with an Intel + NVIDIA RTX 4060 hybrid laptop, modern `nvidia` / `nvidia-open` drivers already enable `nvidia-drm.modeset=1` and explicit sync out of the box, and `smithay` handles multi-GPU rendering cleanly without manual DRM kernel flag gymnastics.

### 1. Essential Packages

```bash
# Core compositor, terminal, X11 bridge, bar, and Wayland portals
pacman -S niri ghostty xwayland-satellite waybar \
          xdg-desktop-portal-gnome xdg-desktop-portal-gtk
```

Because Niri doesn't embed XWayland directly the way `wlroots` compositors do, `xwayland-satellite` bridges legacy X11 apps cleanly as a standalone Wayland client.

### 2. KDL Configuration (`~/.config/niri/config.kdl`)

Niri uses KDL (a clean, human-readable document language) rather than a bespoke config DSL. Very easy to maintain, complete opposite of Hyprland that decides to change config formats every few updates (another reason I lost interest in hyprland).

## Talking to Niri via IPC (Waybar & Quickshell)

One of the best parts about ricing Niri is its clean, JSON-based IPC exposed over a Unix socket (`$NIRI_SOCKET`) and wrapped by the `niri msg` CLI. Instead of scraping logs or polling state, external bars and shells can subscribe to a live newline-delimited JSON event stream and dispatch compositor actions directly:

```bash
# Query current workspaces or focused window as JSON
niri msg -j workspaces
niri msg -j focused-window

# Stream live compositor events (workspace switches, focus changes, layout updates)
niri msg -j event-stream

# Trigger compositor actions from bar click handlers or scripts
niri msg action focus-workspace 2
```

- **Waybar** ships built-in `niri/workspaces`, `niri/window`, and `niri/language` modules that talk straight to `$NIRI_SOCKET` for instant workspace indicators and click-to-focus switching with zero shell scripts.
- **Quickshell** takes this even further — hooking a `Process` onto `niri msg -j event-stream` (or connecting directly to `$NIRI_SOCKET`) lets you pipe `WorkspacesChanged`, `WorkspaceActivated`, and `WindowFocusChanged` events straight into reactive QML bindings for custom-animated bars, workspace pills, and overlays.

> Launching Waybar or Quickshell via `spawn-at-startup` in `config.kdl` automatically inherits `$NIRI_SOCKET`, so the IPC connection comes up cleanly with the session.

## Verdict

The mental shift from *managing windows* to *navigating a workspace strip* took about 12 hours to master. Now, jumping between spotify, discord, vscodium, neovim etc., without squinting or minimizing feels like the natural evolution of my setup.

