# Personal Retreat

Your quarterly Personal Retreat, step by step, inside Obsidian.

Once a quarter, step away from the noise. Reflect on the last 90 days, recommit to what matters, and plan the next 90. Personal Retreat walks you through the same 8-step process as the [Personal Retreat Planner](https://retreat.practicalpkm.com), in about 8 hours, with a timer for each step. Everything you write is saved to a retreat note in your vault as you go, so you can stop whenever you like and pick up where you left off.

![The Wheel of Life step at a small window size](screenshots/04-wheel-of-life.png)

## The 8 steps

1. **Vision & Values** (30 min): your LifeTheme and your core values.
2. **Journal Review** (60 min): notes on what stood out in the last 90 days.
3. **Ideal Future** (30 min): a day in the life of future you.
4. **Wheel of Life** (60 min): rate 9 areas of your life from 1 to 10, with the chart filling in as you go. Rename any area to fit your life.
5. **Retrospective: Looking Back** (60 min): what you accomplished, what went well, and what could have gone better.
6. **Retrospective: Looking Ahead** (2 hours): what you should start, stop and keep doing.
7. **Set Your Intentions** (60 min): one or two goals for the next 90 days, with your two lowest-scoring areas beside them.
8. **Review & Revise Your Perfect Week** (60 min): block out your ideal week on a calendar.

After step 5 it suggests a short break.

## Use it

Click the compass in the ribbon, or run **Personal Retreat: Start my personal retreat** from the command palette. The retreat opens in its own tab, so your notes and journal stay a click away.

- **Timers:** tap the ring next to a step's title to start its timer. Tap it again to pause, resume or reset. When the time's up you get a soft chime and a notice, even if the retreat tab isn't in front.
- **Moving on:** Next, or ⌘↩ (Ctrl+Enter on Windows and Linux). Enter makes a new line; each line becomes a bullet in your note.
- **The calendar:** click and drag on a day to add a block, then type its name. Click a block to rename, recolor, duplicate or delete it. Drag a block to move it, hold ⌥/Alt while dragging to drop a copy, and drag its top or bottom edge to change its times. Type a theme under any day, and use the gear to change the hours shown.
- **Picking up again:** run the command again and it offers to pick up where you left off. You can also type straight into the note; the retreat reads whatever's there.
- **Another quarter:** the **Planning** menu on the first screen (and on the welcome-back and last screens) switches between this quarter and the next. Nothing is created until you press Start.

## What it writes

The retreat note goes in `Personal Retreats/2027 Q1.md`, named for the quarter you're planning (in the last three weeks of a quarter, that's the next one). It's the same note the Personal Retreat Planner's Obsidian download makes: your LifeTheme and values, the Wheel of Life chart and scores, your journal notes, your ideal future, the retrospective, start/stop/keep, your goals, and your perfect week.

Your Wheel of Life scores are saved as the note's properties (`spirit`, `mind`, `body`, `friends`, `family`, `significantOther`, `work`, `mission` and `money`), so you can compare them from one retreat to the next. The plugin draws the chart itself, so you don't need any other plugin.

The retreat note embeds your **My LifeTheme** and **My Core Values** notes and links to **My Ideal Week**. If your vault doesn't have them yet, the plugin makes them in `Personal Retreats/` from what you write, keeps them up to date, and starts your next retreat from them. If you already have those notes, the retreat starts from them and never changes them.

## Send to ObsiFocus

The last screen can send your retreat to [ObsiFocus](https://obsifocus.app) on your Mac or iPhone. The retreat travels inside the link itself; ObsiFocus asks which quarter it's for before it saves anything. The first time, Obsidian asks whether to open `obsifocus` links.

## Privacy

Everything stays in your vault. The plugin never sends anything anywhere; Send to ObsiFocus only opens the ObsiFocus app on your own device.

## Install

**With BRAT:** in the BRAT plugin's settings, click **Add beta plugin**, paste in `https://github.com/bobbleheadjoe/personal-retreat-plugin`, and click **Add plugin**.

**By hand:**

1. Download `personal-retreat-0.1.0.zip` from the [latest release](https://github.com/bobbleheadjoe/personal-retreat-plugin/releases/latest).
2. Unzip it into your vault's `.obsidian/plugins/` folder, so you end up with `.obsidian/plugins/personal-retreat/`.
3. Turn on **Personal Retreat** in Settings → Community plugins.

## About

Personal Retreat is a gift from [Practical PKM](https://practicalpkm.com).

MIT License.
