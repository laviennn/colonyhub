import type { ClientDetail, ClientListItem, LeadDetail, LeadListItem, RenewalListItem } from '@colonyhub/db';
import type { WithoutTimestamps } from '../shared';

/** What this user may do, decided on the server. The API checks it again. */
export type ClientAccess = { create: boolean; edit: boolean; delete: boolean };

export type LeadItem = WithoutTimestamps<LeadListItem>;
export type LeadView = WithoutTimestamps<LeadDetail>;
export type ClientItem = WithoutTimestamps<ClientListItem>;
export type ClientView = WithoutTimestamps<ClientDetail>;
export type RenewalItem = WithoutTimestamps<RenewalListItem>;
export type ContactView = ClientView['contacts'][number];
export type AccessView = ClientView['accessRecords'][number];
