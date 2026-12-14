// Minimal client for the parts of the Supernotes API the blog needs.
// Reference: https://developer.supernotes.app/api-reference

const API = "https://api.supernotes.app/v1";

// Every card that is a direct child of this card is a blog article.
export const BLOG_ARTICLES_CARD_ID = "ea01500d-d244-44d8-9e85-ead7ecc53315";

export const TAG_TO_PUBLISH = "publish";
export const TAG_ONCE_PUBLISHED = "published";

// Without these, select can leave out child cards (see supernotes-mcp #10).
const ALL_MEMBERSHIP_STATUSES = [-2, -1, 0, 1, 2];

export type CardData = {
  id: string;
  name: string;
  html: string;
  tags: string[];
  created_when: string;
  modified_when: string;
  targeted_when: string | null;
};

export type Card = {
  data: CardData;
  membership?: { total_child_count?: number };
};

export type CardCollection = Record<string, Card>;

export class SupernotesClient {
  /** Number of API calls made so far. Free Workers get 50 per invocation. */
  calls = 0;

  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  private async request<T>(method: string, path: string, body: unknown): Promise<T> {
    this.calls++;
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Api-Key": this.apiKey,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok && res.status !== 207) {
      throw new Error(`Supernotes ${method} ${path} failed: ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as T;
  }

  private select(criteria: Record<string, unknown>): Promise<CardCollection> {
    return this.request("POST", "/cards/get/select", {
      include_membership_statuses: ALL_MEMBERSHIP_STATUSES,
      ...criteria,
    });
  }

  /** Articles (direct children of the blog card) carrying the given tag. */
  articlesTagged(tag: string): Promise<CardCollection> {
    return this.select({
      parent_id: BLOG_ARTICLES_CARD_ID,
      filter_group: {
        type: "group",
        op: "and",
        filters: [{ type: "tag", op: "contains", arg: tag }],
      },
    });
  }

  children(cardId: string): Promise<CardCollection> {
    return this.select({ parent_id: cardId });
  }

  /** Swap the `publish` tag for `published`, for all given cards in one call. */
  async markPublished(cards: Card[]): Promise<void> {
    if (cards.length === 0) return;
    const updates: Record<string, { data: { tags: string[] } }> = {};
    for (const { data } of cards) {
      const tags = data.tags.filter((t) => t !== TAG_TO_PUBLISH && t !== TAG_ONCE_PUBLISHED);
      updates[data.id] = { data: { tags: [...tags, TAG_ONCE_PUBLISHED] } };
    }
    const result = await this.request<Record<string, { success: boolean; payload: unknown }>>(
      "PATCH",
      "/cards",
      updates,
    );
    const failed = Object.entries(result).filter(([, r]) => !r.success);
    if (failed.length) {
      throw new Error(`Tagging as published failed: ${JSON.stringify(failed)}`);
    }
  }
}

/** A child card may report how many children it has; 0 means we can skip fetching them. */
export const hasNoChildren = (card: Card): boolean => card.membership?.total_child_count === 0;
