import type { ClientDetail, ClientListItem, LeadDetail, LeadListItem, RenewalListItem } from '@colonyhub/db';
import type { WithoutTimestamps } from '../shared';

/** What this user may do, decided on the server. The API checks it again. */
export type ClientAccess = {
  create: boolean;
  edit: boolean;
  delete: boolean;
  /** Of the proposals menu: shows the ways to start a proposal for this client. */
  createProposal: boolean;
};

export type LeadItem = WithoutTimestamps<LeadListItem>;
/** What saving a lead answers: the lead alone, without the name of its client. */
export type SavedLead = Omit<LeadItem, 'clientName'>;
export type LeadView = WithoutTimestamps<LeadDetail>;
export type ClientItem = WithoutTimestamps<ClientListItem>;
/** The page leaves the activities out: LeadDetail reads those of one lead when it is opened. */
export type ClientView = Omit<WithoutTimestamps<ClientDetail>, 'leads'> & {
  leads: Omit<WithoutTimestamps<ClientDetail>['leads'][number], 'activities'>[];
};
export type RenewalItem = WithoutTimestamps<RenewalListItem>;
export type SavedRenewal = Omit<RenewalItem, 'clientName'>;
export type ContactView = ClientView['contacts'][number];
export type AccessView = ClientView['accessRecords'][number];
