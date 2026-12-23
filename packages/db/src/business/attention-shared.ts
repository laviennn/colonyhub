import {
  attentionState,
  withoutPrivateText,
  type AttentionItem as Item,
  type AttentionKind,
  type IsoDate,
} from '@colonyhub/content/business';
import type { MenuKey, PermissionSubject } from '../menus';

export type AttentionItem = Item<MenuKey>;

export type AttentionContext = { today: IsoDate; now: Date; subject: PermissionSubject };

/** One kind of reminder: a single query, only made for someone who may see its menu. */
export type AttentionRule = {
  menu: MenuKey;
  /** For what only a superadmin can solve. */
  superadminOnly?: boolean;
  find: (context: AttentionContext) => Promise<AttentionItem[]>;
};

/** Names in the title are cleaned here, so a rule cannot forget it. */
export function attentionItem(
  { today }: Pick<AttentionContext, 'today'>,
  item: { kind: AttentionKind; menu: MenuKey; title: string; clientName: string | null; dueOn: IsoDate; href: string },
): AttentionItem {
  return {
    ...item,
    title: withoutPrivateText(item.title),
    clientName: item.clientName === null ? null : withoutPrivateText(item.clientName),
    state: attentionState(item.dueOn, today),
  };
}
