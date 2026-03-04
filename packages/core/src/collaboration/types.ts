export interface ScratchpadSection {
  name: string;
  content: string;
  author: string;
  version: number;
  updatedAt: Date;
}

export interface ScratchpadMeta {
  name: string;
  author: string;
  version: number;
  updatedAt: Date;
}

export interface ScratchpadOptions {
  maxSections?: number;
  maxContentSize?: number;
}
