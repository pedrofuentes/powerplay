import type { ScratchpadSection, ScratchpadMeta, ScratchpadOptions } from "./types.js";

/**
 * In-memory shared scratchpad for collaborative drafting between agents.
 * Supports named sections with version and author tracking.
 * @public
 */
export class Scratchpad {
  private sections: Map<string, ScratchpadSection> = new Map();
  private readonly maxSections: number;
  private readonly maxContentSize: number;

  constructor(options?: ScratchpadOptions) {
    this.maxSections = options?.maxSections ?? 100;
    this.maxContentSize = options?.maxContentSize ?? 100_000;
  }

  private normalizeKey(name: string): string {
    return name.toLowerCase();
  }

  write(name: string, content: string, author: string): ScratchpadSection {
    const key = this.normalizeKey(name);

    if (this.maxContentSize > 0 && content.length > this.maxContentSize) {
      throw new Error(
        `Content size (${content.length}) exceeds max (${this.maxContentSize}) for section "${name}".`,
      );
    }

    const existing = this.sections.get(key);

    if (!existing && this.maxSections > 0 && this.sections.size >= this.maxSections) {
      throw new Error(
        `Section limit (${this.maxSections}) reached. Cannot create section "${name}".`,
      );
    }

    const section: ScratchpadSection = {
      name: existing?.name ?? name,
      content,
      author,
      version: (existing?.version ?? 0) + 1,
      updatedAt: new Date(),
    };

    this.sections.set(key, section);
    return section;
  }

  read(name: string): ScratchpadSection | undefined {
    return this.sections.get(this.normalizeKey(name));
  }

  readAll(): ScratchpadSection[] {
    return Array.from(this.sections.values());
  }

  append(name: string, content: string, author: string): ScratchpadSection {
    const key = this.normalizeKey(name);
    const existing = this.sections.get(key);

    if (existing) {
      const newContent = existing.content + content;
      if (this.maxContentSize > 0 && newContent.length > this.maxContentSize) {
        throw new Error(
          `Appended content size (${newContent.length}) would exceed max (${this.maxContentSize}) for section "${name}".`,
        );
      }
      const updated: ScratchpadSection = {
        ...existing,
        content: newContent,
        author,
        version: existing.version + 1,
        updatedAt: new Date(),
      };
      this.sections.set(key, updated);
      return updated;
    }

    return this.write(name, content, author);
  }

  list(): ScratchpadMeta[] {
    return Array.from(this.sections.values()).map((s) => ({
      name: s.name,
      author: s.author,
      version: s.version,
      updatedAt: s.updatedAt,
    }));
  }

  clear(): void {
    this.sections.clear();
  }

  get sectionCount(): number {
    return this.sections.size;
  }
}
