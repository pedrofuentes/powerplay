import type { NamingStrategy } from "../team/types.js";

export const PHONETIC_NAMES = [
  "Alpha",
  "Bravo",
  "Charlie",
  "Delta",
  "Echo",
  "Foxtrot",
  "Golf",
  "Hotel",
  "India",
  "Juliet",
  "Kilo",
  "Lima",
  "Mike",
  "November",
  "Oscar",
  "Papa",
  "Quebec",
  "Romeo",
  "Sierra",
  "Tango",
  "Uniform",
  "Victor",
  "Whiskey",
  "X-ray",
  "Yankee",
  "Zulu",
] as const;

export const CELESTIAL_NAMES = [
  "Mercury",
  "Venus",
  "Mars",
  "Jupiter",
  "Saturn",
  "Neptune",
  "Orion",
  "Sirius",
  "Vega",
  "Rigel",
  "Altair",
  "Polaris",
  "Castor",
  "Deneb",
  "Spica",
  "Antares",
  "Procyon",
  "Canopus",
  "Arcturus",
  "Capella",
] as const;

/**
 * Generate an agent display name based on the team's naming strategy.
 * @param strategy - The naming strategy to use
 * @param index - Zero-based index of the agent in the team
 * @param roleTitle - The agent's role title (used for role-title and custom strategies)
 */
export function generateAgentName(
  strategy: NamingStrategy,
  index: number,
  roleTitle?: string,
): string {
  switch (strategy) {
    case "role-title":
      return roleTitle || "Agent";

    case "phonetic":
      return pickFromList(PHONETIC_NAMES, index);

    case "celestial":
      return pickFromList(CELESTIAL_NAMES, index);

    case "numbered":
      return `Agent ${index + 1}`;

    case "custom":
      return roleTitle || "Agent";
  }
}

function pickFromList(list: readonly string[], index: number): string {
  const cycle = Math.floor(index / list.length);
  const pos = index % list.length;
  return cycle === 0 ? list[pos] : `${list[pos]} ${cycle + 1}`;
}
