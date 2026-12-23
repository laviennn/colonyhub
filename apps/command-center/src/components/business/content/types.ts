import type { ContentItemRecord } from '@colonyhub/db';
import type { ClientLocale } from '@colonyhub/content/business';
import type { WithoutTimestamps } from '../shared';

/** What this user may do, decided on the server. The API checks it again. */
export type ContentAccess = {
  create: boolean;
  edit: boolean;
  /** Sends content to the client. */
  publish: boolean;
  /** Cancels content. */
  delete: boolean;
};

export type ContentItem = WithoutTimestamps<ContentItemRecord>;

/** The client whose calendar is open. */
export type CalendarClient = {
  id: string;
  name: string;
  locale: ClientLocale;
  /** Of the main contact, for people who may see clients. */
  whatsappDigits: string | null;
};
