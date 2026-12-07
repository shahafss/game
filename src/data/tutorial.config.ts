import type { TutorialLine, TutorialScript } from "@/types/tutorial"

// Feature 044 (data-model.md section 3): the one data file of the new-player tutorial. Every word the
// guide says or shows lives here.

export const GUIDE_NAME = "Pip"
export const TUTORIAL_LETTERS_PER_SECOND = 40
export const TUTORIAL_MAX_LINE_LENGTH = 140
/** The guide's sprite strip: frames side by side, played as one loop (research R26, FR-052). */
export const GUIDE_SPRITE = { frames: 18, frameWidth: 240, frameHeight: 152, loopMs: 1200 } as const

export const TUTORIAL_LABELS = {
  skip: "Skip",
  ready: "Ready!",
  skipQuestion: "Skip the tutorial?",
  skipYes: "Yes",
  skipNo: "No",
  replay: "Replay tutorial",
  continueHint: "Tap to continue",
} as const

const tapLine = (id: string, text: string, target: TutorialLine["target"]): TutorialLine => ({
  id,
  text,
  target,
  wait: "tap",
  interactive: false,
  tab: "battle",
  opensTab: null,
})

/** Revision 1: a line on another tab than Battle (the Character and side tours), waiting for a tap. */
const tourLine = (
  id: string,
  text: string,
  target: TutorialLine["target"],
  tab: NonNullable<TutorialLine["tab"]>
): TutorialLine => ({
  id,
  text,
  target,
  wait: "tap",
  interactive: false,
  tab,
  opensTab: null,
})

/** Revision 1: a line that waits for the player to open `opensTab` (the tab button is lit). */
const tabLine = (
  id: string,
  text: string,
  target: TutorialLine["target"],
  opensTab: NonNullable<TutorialLine["opensTab"]>
): TutorialLine => ({
  id,
  text,
  target,
  wait: "tab",
  interactive: true,
  tab: null,
  opensTab,
})

export const TUTORIAL_SCRIPT: TutorialScript = {
  tour: [
    tapLine("welcome-1", "Hey there, hero! Welcome to Gem Survivor!", null),
    tapLine("welcome-2", "I'm Pip. Let me show you around. It only takes a minute.", null),
    tapLine(
      "welcome-3",
      "Out there, monsters swarm in. Survive, grab what they drop, and come back stronger.",
      null
    ),
    tapLine(
      "currencies-1",
      "Up here is your treasure: gold and diamonds. You win both in battle and spend them on your gear.",
      "currencies"
    ),
    tapLine(
      "heroes-1",
      "These are your three heroes: the Warrior, the Archer and the Mage. Each one fights in its own way.",
      "heroes"
    ),
    tapLine(
      "heroes-2",
      "Every hero has its own level. Battles give XP, the bar fills, and the hero grows stronger.",
      "heroes"
    ),
    tapLine(
      "heroes-3",
      "The line with the lightning bolt is the hero's special skill. You'll see it in battle.",
      "heroes"
    ),
    {
      id: "heroes-pick",
      text: "Now swipe and choose who fights first. You can switch between battles any time.",
      target: "heroes",
      wait: "button",
      interactive: true,
      tab: "battle",
      opensTab: null,
    },
    tapLine(
      "stage-1",
      "This is your stage. Survive the clock and beat its bosses to open the next stage.",
      "stage"
    ),
    tapLine(
      "stage-2",
      "Normal comes first. Win it and Hard opens, with tougher monsters. Your best time shows here too.",
      "stage"
    ),
    tapLine(
      "stage-3",
      "Later you can tap the card to go back to any stage you've opened.",
      "stage"
    ),
    tapLine(
      "tabs-1",
      "Down here are the Blacksmith, your Character, Skills and the Shop. We'll visit them later.",
      "tabs"
    ),
  ],
  startBattle: [
    {
      id: "start-1",
      text: "Enough talk! Press START BATTLE and show me what you've got!",
      target: "start",
      wait: "start",
      interactive: true,
      tab: "battle",
      opensTab: null,
    },
  ],
  // Revision 1 (FR-053, FR-055): "Welcome back", the Character tab, then the Character tour.
  closing: [
    tapLine("closing-1", "Welcome back! That was a real fight.", null),
    tabLine(
      "closing-tab",
      "Let's see what you brought home. Tap the Character tab!",
      "tabCharacter",
      "character"
    ),
    tourLine(
      "character-1",
      "These are your hero's gear slots. Whatever is worn here powers up your hero.",
      "characterSlots",
      "character"
    ),
    tourLine(
      "character-2",
      "ATK is how hard you hit. HP is how much damage you can take before you fall.",
      "characterPower",
      "character"
    ),
    tourLine(
      "character-3",
      "Here are all your hero's stats. Gear, levels and skills all raise them.",
      "characterStats",
      "character"
    ),
    tourLine(
      "character-4",
      "Everything you find in battle lands here. Tap an item, then Equip to wear it.",
      "characterInventory",
      "character"
    ),
    tourLine(
      "character-5",
      "To take something off, tap it in its slot and choose Unequip.",
      "characterSlots",
      "character"
    ),
    tourLine(
      "character-6",
      "That's all for now. Everything is open, so go win some battles!",
      null,
      "character"
    ),
  ],
  // Revision 1 (FR-058, FR-060): the one-time side tours.
  skillsTour: [
    tabLine(
      "skills-tab",
      "You have a skill point to spend! Tap the Skills tab.",
      "tabSkills",
      "skills"
    ),
    tourLine(
      "skills-1",
      "Every level-up gives your hero one point. Your unspent points show here.",
      "skillsPoints",
      "skills"
    ),
    tourLine(
      "skills-2",
      "Spend points on this tree. Every node makes your hero stronger in its own way.",
      "skillsTree",
      "skills"
    ),
    tourLine(
      "skills-3",
      "Tap a node to see what it does, then rank it up. Deeper nodes open as you go.",
      "skillsTree",
      "skills"
    ),
    tourLine(
      "skills-4",
      "The tree splits into paths. Picking one closes the others for good, so choose with care.",
      "skillsTree",
      "skills"
    ),
    tourLine(
      "skills-5",
      "Each hero has their own points and tree. Go spend that point!",
      null,
      "skills"
    ),
  ],
  blacksmithTour: [
    tabLine(
      "blacksmith-tab",
      "Ooh, an upgrade material! Let's visit the Blacksmith. Tap the Blacksmith tab.",
      "tabBlacksmith",
      "blacksmith"
    ),
    tourLine(
      "blacksmith-1",
      "The Blacksmith works in two modes: Upgrade and Enhance.",
      "blacksmithModes",
      "blacksmith"
    ),
    tourLine(
      "blacksmith-2",
      "Tap a piece of gear to put it on the anvil. Your scrolls and stones are under Materials.",
      "blacksmithInventory",
      "blacksmith"
    ),
    tourLine(
      "blacksmith-3",
      "Upgrading costs gold and scrolls (and diamonds from +6) and raises the item's level, all the way to +15.",
      "blacksmithAnvil",
      "blacksmith"
    ),
    tourLine(
      "blacksmith-4",
      "The scroll's rank must match the item's rarity. From +4 an upgrade can fail, and from +8 a fail can cost a level.",
      "blacksmithAnvil",
      "blacksmith"
    ),
    tourLine(
      "blacksmith-5",
      "Enhance uses a stone to add 1 to 3 random bonus options. A Purity Stone wipes them so you can try again.",
      "blacksmithModes",
      "blacksmith"
    ),
    tourLine("blacksmith-6", "Now go make your gear shine!", null, "blacksmith"),
  ],
}
