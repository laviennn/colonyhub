import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN_MENUS } from '@colonyhub/db/menus';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Keeps every business route behind businessRoute and every business page behind businessPage.
 * A folder counts as business unless it is listed here, so a new one cannot be forgotten.
 */
const CORE_API = ['account', 'articles', 'auth', 'cron', 'roles', 'settings', 'site-settings', 'tracking', 'users'];
/** Reads whose permission depends on the record, so they may use `allow` instead of a menu and action. */
const RECORD_ROUTES = ['api/business/files/[id]/route.ts'];
/** Lookups by POST that may skip the limit on changes, because their question holds personal data. */
const READ_ONLY_ROUTES = ['api/business/clients/duplicates/route.ts', 'api/business/kols/duplicates/route.ts'];
/** Routes whose amounts are for everyone who may use them: whoever writes a proposal needs its prices. */
const OPEN_AMOUNT_ROUTES = [
  'api/business/proposals/[id]/cancel/route.ts',
  'api/business/proposals/[id]/route.ts',
  'api/business/proposals/[id]/send/route.ts',
  'api/business/proposals/route.ts',
];
const CORE_PAGES = ['', 'account', 'articles', 'changelog', 'login', 'settings', 'site-settings', 'tracking'];

const APP_DIR = fileURLToPath(new URL('../../app', import.meta.url));
const HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

type Problem = string;

/** The business route and page files under an app folder, relative to it. */
function findBusinessFiles(appDir: string): string[] {
  return fs
    .readdirSync(appDir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /(^|\/)(route|page)\.(ts|tsx|js|jsx)$/.test(file))
    .filter((file) => {
      // Route groups and parallel routes are not part of the address.
      const segments = path.dirname(file).split('/').filter((part) => !/^(\.|\(.*\)|@.*)$/.test(part));
      return segments[0] === 'api'
        ? !CORE_API.includes(segments[1] ?? '')
        : !CORE_PAGES.includes(segments[0] ?? '');
    })
    .sort();
}

function checkFile(file: string, source: string): Problem[] {
  const problems: Problem[] = [];
  const isRoute = /(^|\/)route\.\w+$/.test(file);
  const [guard, guardModule] = isRoute
    ? ['businessRoute', '@/lib/business-route']
    : ['businessPage', '@/lib/business-page'];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const report = (message: string) => problems.push(`${file}: ${message}`);

  const guardImported = tree.statements.some(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === guardModule &&
      statement.importClause?.namedBindings !== undefined &&
      ts.isNamedImports(statement.importClause.namedBindings) &&
      statement.importClause.namedBindings.elements.some((item) => item.name.text === guard && !item.propertyName),
  );
  // Constants of this file by name. A name used twice, or one that can change, is not followed.
  const constants = new Map<string, ts.Node | null>();
  const collect = (node: ts.Node): void => {
    const isConst =
      ts.isVariableDeclaration(node) &&
      ts.isVariableDeclarationList(node.parent) &&
      (node.parent.flags & ts.NodeFlags.BlockScoped) === ts.NodeFlags.Const;
    if ((ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name && ts.isIdentifier(node.name)) {
      const value = ts.isFunctionDeclaration(node) ? node : isConst ? (node.initializer ?? null) : null;
      constants.set(node.name.text, constants.has(node.name.text) ? null : value);
    }
    ts.forEachChild(node, collect);
  };
  collect(tree);

  /** Drops parentheses and type syntax, and follows a name to its constant. */
  const resolve = (node: ts.Node | undefined, depth = 0): ts.Node | undefined => {
    if (!node || depth > 10) return undefined;
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      return resolve(node.expression, depth + 1);
    }
    if (ts.isIdentifier(node)) return resolve(constants.get(node.text) ?? undefined, depth + 1);
    return node;
  };
  /** The options written out by name, or undefined if a spread or computed name could change them. */
  const plainProperties = (node: ts.Node | undefined) => {
    if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
    const entries = new Map<string, ts.ObjectLiteralElementLike>();
    for (const property of node.properties) {
      if (!property.name || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) return undefined;
      if (entries.has(property.name.text)) return undefined;
      entries.set(property.name.text, property);
    }
    return entries;
  };
  const valueOf = (property: ts.ObjectLiteralElementLike | undefined) =>
    property && ts.isPropertyAssignment(property)
      ? property.initializer
      : property && ts.isShorthandPropertyAssignment(property)
        ? property.name
        : property;
  const isPair = (node: ts.Node | undefined) => {
    const properties = plainProperties(resolve(node));
    return Boolean(properties?.has('menu') && properties.has('action'));
  };
  /** True when every permission this expression can give is written in this file; checkPair reads those. */
  const isKnownAccess = (expression: ts.Node | undefined, depth = 0): boolean => {
    const node = resolve(expression);
    if (!node || depth > 10) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword || isPair(node)) return true;
    if (ts.isConditionalExpression(node)) {
      return isKnownAccess(node.whenTrue, depth + 1) && isKnownAccess(node.whenFalse, depth + 1);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
      return isKnownAccess(node.left, depth + 1) && isKnownAccess(node.right, depth + 1);
    }
    if (ts.isElementAccessExpression(node) || ts.isPropertyAccessExpression(node)) {
      const entries = plainProperties(resolve(node.expression));
      return Boolean(entries?.size) && [...entries!.values()].every((entry) => isKnownAccess(valueOf(entry), depth + 1));
    }
    return false;
  };
  const isKnownAuthorize = (property: ts.ObjectLiteralElementLike | undefined) => {
    const node = resolve(valueOf(property));
    if (!node || !ts.isFunctionLike(node) || !('body' in node) || !node.body) return false;
    if (!ts.isBlock(node.body)) return isKnownAccess(node.body);
    const answers: (ts.Expression | undefined)[] = [];
    const findReturns = (child: ts.Node): void => {
      if (ts.isReturnStatement(child)) answers.push(child.expression);
      else if (!ts.isFunctionLike(child)) ts.forEachChild(child, findReturns);
    };
    ts.forEachChild(node.body, findReturns);
    return answers.length > 0 && answers.every((answer) => isKnownAccess(answer));
  };
  const isKnownList = (property: ts.ObjectLiteralElementLike) => {
    const node = resolve(valueOf(property));
    return node !== undefined && ts.isArrayLiteralExpression(node) && node.elements.every(isPair);
  };

  const isGuarded = (name: string, expression: ts.Expression | undefined) => {
    if (!guardImported || !expression || !ts.isCallExpression(expression)) return false;
    if (!ts.isIdentifier(expression.expression) || expression.expression.text !== guard) return false;
    const options = plainProperties(expression.arguments[0]);
    if (!options) return false;
    if (options.has('also') && !isKnownList(options.get('also')!)) return false;
    if (options.has('readOnly') && !(name === 'POST' && READ_ONLY_ROUTES.includes(file))) return false;
    if (options.has('openAmounts') && !OPEN_AMOUNT_ROUTES.includes(file)) return false;
    if (options.has('allow')) {
      const isOnlyGuard = !['authorize', 'menu', 'action'].some((option) => options.has(option));
      return name === 'GET' && RECORD_ROUTES.includes(file) && isOnlyGuard;
    }
    if (options.has('authorize')) return isRoute && isKnownAuthorize(options.get('authorize'));
    return options.has('menu') && options.has('action');
  };

  let exported = 0;
  const check = (name: string, expression: ts.Expression | undefined) => {
    if (isRoute ? !HTTP_METHODS.has(name) : name !== 'default' && name !== 'generateMetadata') return;
    exported += 1;
    if (!isGuarded(name, expression)) {
      report(`${name} must be exported as ${guard}(...), with every permission written out in this file, and readOnly and openAmounts only where they are listed`);
    }
  };
  for (const statement of tree.statements) {
    const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
    const has = (kind: ts.SyntaxKind) => modifiers.some((modifier) => modifier.kind === kind);
    if (ts.isExportAssignment(statement)) {
      check('default', statement.expression);
    } else if (ts.isExportDeclaration(statement) && !statement.isTypeOnly) {
      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const item of statement.exportClause.elements) check(item.name.text, undefined);
      } else {
        report('export * can hide a handler');
      }
    } else if (ts.isVariableStatement(statement) && has(ts.SyntaxKind.ExportKeyword)) {
      const isConst = (statement.declarationList.flags & ts.NodeFlags.BlockScoped) === ts.NodeFlags.Const;
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          check(declaration.name.text, isConst ? declaration.initializer : undefined);
        } else {
          report('write each export by its own name');
        }
      }
    } else if (
      (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) &&
      has(ts.SyntaxKind.ExportKeyword)
    ) {
      check(has(ts.SyntaxKind.DefaultKeyword) ? 'default' : (statement.name?.text ?? ''), undefined);
    }
  }
  if (exported === 0) report(`nothing is exported as ${guard}(...)`);

  // Superadmin passes every check, so a menu or action that does not exist would go unnoticed.
  const checkPair = (menu: ts.Node | undefined, action: ts.Node | undefined, node: ts.Node) => {
    if (!menu || !action || !ts.isStringLiteralLike(menu) || !ts.isStringLiteralLike(action)) {
      report(`write the menu and action as plain text in ${node.getText(tree).slice(0, 80)}`);
    } else if (!ADMIN_MENUS.some((m) => m.key === menu.text && m.actions.some((a) => a === action.text))) {
      report(`${menu.text}:${action.text} is not in ADMIN_MENUS`);
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const value = (name: string) => {
        const property = node.properties.find((candidate) => candidate.name?.getText(tree) === name);
        return property && ts.isPropertyAssignment(property) ? property.initializer : property;
      };
      const [menu, action] = [value('menu'), value('action')];
      if (menu && action) checkPair(menu, action, node);
    }
    if (ts.isCallExpression(node)) {
      const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression;
      const name = ts.isIdentifier(callee) ? callee.text : '';
      if (name === 'can') checkPair(node.arguments[0], node.arguments[1], node);
      if (name === 'hasMenuPermission') checkPair(node.arguments[1], node.arguments[2], node);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return problems;
}

function checkApp(appDir: string): { files: string[]; problems: Problem[] } {
  const files = findBusinessFiles(appDir);
  return {
    files,
    problems: files.flatMap((file) => checkFile(file, fs.readFileSync(path.join(appDir, file), 'utf8'))),
  };
}

it('every business route and page of this app is guarded', () => {
  expect(checkApp(APP_DIR).problems).toEqual([]);
});

describe('the check itself', () => {
  const ROUTE = "import { businessRoute } from '@/lib/business-route';\n";
  const PAGE = "import { businessPage } from '@/lib/business-page';\n";
  const route = (source: string) => checkFile('api/business/contoh/route.ts', source);
  const page = (source: string) => checkFile('contoh/page.tsx', source);

  it('accepts guarded routes and pages', () => {
    expect(
      route(`${ROUTE}
        export const dynamic = 'force-dynamic';
        export const GET = businessRoute({ menu: 'insights', action: 'view', handler: async () => list() });
        const KINDS = { artikel: { menu: 'insights', action: 'publish' }, pelacak: { menu: 'tracking', action: 'edit' } };
        export const POST = businessRoute({
          authorize: async ({ params }) => KINDS[params.kind] ?? null,
          also: [{ menu: 'settings', action: 'delete' }],
          handler: async ({ can }) => (can('insights', 'edit') ? save() : refuse()),
        });`),
    ).toEqual([]);
    expect(
      page(`${PAGE}
        export const metadata = { title: 'Contoh' };
        export default businessPage<Props>({ menu: 'insights', action: 'view' }, async (props, { can }) => (
          <Isi canEdit={can('insights', 'edit')} />
        ));`),
    ).toEqual([]);
  });

  it('accepts an authorize whose every answer is written in the file', () => {
    expect(
      route(`${ROUTE}
        const KINDS = { artikel: { menu: 'insights', action: 'publish' }, pelacak: { menu: 'tracking', action: 'edit' } } as const satisfies Record<string, Access>;
        const ALSO: Access[] = [{ menu: 'settings', action: 'delete' }];
        async function authorize({ params }) {
          const link = await findLink(params.id);
          if (!link) return null;
          const access = KINDS[link.kind];
          return access ?? null;
        }
        export const POST = businessRoute({ authorize, also: ALSO, handler });
        export const DELETE = businessRoute({
          async authorize({ params }) {
            const items = (await list()).filter((item) => { return item.open; });
            return items.length > 0 ? KINDS.artikel : null;
          },
          handler,
        });`),
    ).toEqual([]);
  });

  it('accepts allow only for reading in the routes listed for it', () => {
    const source = (method: string, extra = '') =>
      `${ROUTE}export const ${method} = businessRoute({ recordType: 'file', allow: async () => true, ${extra}handler });`;
    const listed = 'api/business/files/[id]/route.ts';
    expect(checkFile(listed, source('GET'))).toEqual([]);
    expect(checkFile(listed, source('DELETE'))).toHaveLength(1);
    expect(checkFile(listed, source('GET', "menu: 'finance', action: 'view', "))).toHaveLength(1);
    expect(checkFile('api/business/contoh/route.ts', source('GET'))).toHaveLength(1);
  });

  it('accepts readOnly only for a POST in the routes listed for it', () => {
    const source = (method: string, value = 'true') =>
      `${ROUTE}export const ${method} = businessRoute({ menu: 'insights', action: 'view', readOnly: ${value}, handler });`;
    const listed = 'api/business/clients/duplicates/route.ts';
    expect(checkFile(listed, source('POST'))).toEqual([]);
    expect(checkFile(listed, source('PATCH'))).toHaveLength(1);
    expect(checkFile('api/business/contoh/route.ts', source('POST'))).toHaveLength(1);
    expect(checkFile('api/business/contoh/route.ts', source('POST', 'isLookup'))).toHaveLength(1);
  });

  it('accepts openAmounts only in the routes listed for it', () => {
    const source = `${ROUTE}export const GET = businessRoute({ menu: 'projects', action: 'view', openAmounts: true, handler });`;
    expect(checkFile('api/business/proposals/route.ts', source)).toEqual([]);
    expect(checkFile('api/business/projects/route.ts', source)).toHaveLength(1);
  });

  it.each([
    ['a function', 'export async function GET() {}'],
    ['a function next to a guarded one', `${ROUTE}export const GET = businessRoute({ menu: 'insights', action: 'view' });\nexport function DELETE() {}`],
    ['an arrow function', 'export const POST = async () => new Response();'],
    ['another wrapper', `${ROUTE}export const PATCH = withLog(businessRoute({ menu: 'insights', action: 'edit' }));`],
    ['a wrapper of the same name', "import { businessRoute } from './own';\nexport const GET = businessRoute({ menu: 'insights', action: 'view' });"],
    ['a local function of the same name', "const businessRoute = (o) => o.handler;\nexport const GET = businessRoute({ menu: 'insights', action: 'view' });"],
    ['a separate export list', `${ROUTE}const GET = async () => {};\nexport { GET };`],
    ['a handler from another file', "export { GET } from './handler';"],
    ['a renamed handler', "export { list as GET } from './handler';"],
    ['export star', "export * from './handler';"],
    ['destructuring', 'export const { GET, POST } = handlers;'],
    ['a method nobody expects', `${ROUTE}export const PUT = async () => new Response();`],
    ['no handler at all', `${ROUTE}export const dynamic = 'force-dynamic';`],
    ['options from elsewhere', `${ROUTE}export const GET = businessRoute(options);`],
    ['a missing permission', `${ROUTE}export const GET = businessRoute({ ...options, handler });`],
    ['an unknown menu', `${ROUTE}export const GET = businessRoute({ menu: 'insight', action: 'view', handler });`],
    ['an action the menu does not have', `${ROUTE}export const GET = businessRoute({ menu: 'tracking', action: 'delete', handler });`],
    ['an unknown pair in also', `${ROUTE}export const GET = businessRoute({ menu: 'insights', action: 'view', also: [{ menu: 'uang', action: 'view' }], handler });`],
    ['an unknown pair in can', `${ROUTE}export const GET = businessRoute({ menu: 'insights', action: 'view', handler: async ({ can }) => can('uang', 'view') });`],
    ['a computed menu', `${ROUTE}export const GET = businessRoute({ menu: MENU, action: 'view', handler });`],
    ['a spread that can replace the permission', `${ROUTE}export const GET = businessRoute({ menu: 'insights', action: 'view', ...other });`],
    ['a computed option', `${ROUTE}export const GET = businessRoute({ menu: 'insights', action: 'view', ['menu']: other });`],
    ['a handler that can be replaced', `${ROUTE}export let GET = businessRoute({ menu: 'insights', action: 'view', handler });\nGET = open;`],
    ['an authorize from another file', `${ROUTE}import { pick } from './pick';\nexport const GET = businessRoute({ authorize: pick, handler });`],
    ['an authorize by the same name from another file', `${ROUTE}import { authorize } from './pick';\nexport const GET = businessRoute({ authorize, handler });`],
    ['an authorize made by a function', `${ROUTE}export const GET = businessRoute({ authorize: makeAuthorize('insights'), handler });`],
    ['an authorize that passes on an unknown answer', `${ROUTE}import { pick } from './pick';\nexport const GET = businessRoute({ authorize: async ({ params }) => pick(params.id), handler });`],
    ['an authorize that uses a list from another file', `${ROUTE}import { KINDS } from './kinds';\nexport const GET = businessRoute({ authorize: async ({ params }) => KINDS[params.kind] ?? null, handler });`],
    ['an authorize list with an imported entry', `${ROUTE}import { REPORT } from './kinds';\nconst KINDS = { artikel: { menu: 'insights', action: 'view' }, laporan: REPORT };\nexport const GET = businessRoute({ authorize: async ({ params }) => KINDS[params.kind], handler });`],
    ['an authorize with one unknown branch', `${ROUTE}export const GET = businessRoute({ authorize: async ({ params }) => { if (params.kind === 'x') return other; return { menu: 'insights', action: 'view' }; }, handler });`],
    ['an authorize answer with a spread', `${ROUTE}export const GET = businessRoute({ authorize: async () => ({ menu: 'insights', action: 'view', ...other }), handler });`],
    ['an also from another file', `${ROUTE}import { ALSO } from './also';\nexport const GET = businessRoute({ menu: 'insights', action: 'view', also: ALSO, handler });`],
    ['an also with an imported entry', `${ROUTE}export const GET = businessRoute({ menu: 'insights', action: 'view', also: [EXTRA], handler });`],
  ])('rejects a route with %s', (_name, source) => {
    expect(route(source).length).toBeGreaterThan(0);
  });

  it.each([
    ['a function', 'export default async function Page() { return null; }'],
    ['an arrow function', 'export default async () => null;'],
    ['a page from another file', "export { default } from './view';"],
    ['the wrong guard', `${ROUTE}export default businessRoute({ menu: 'insights', action: 'view' });`],
    ['metadata read before the guard', `${PAGE}export async function generateMetadata() {}\nexport default businessPage({ menu: 'insights', action: 'view' }, render);`],
    ['a spread that can replace the permission', `${PAGE}export default businessPage({ menu: 'insights', action: 'view', ...other }, render);`],
    ['an unknown menu', `${PAGE}export default businessPage({ menu: 'uang', action: 'view' }, render);`],
    ['authorize instead of a permission', `${PAGE}export default businessPage({ authorize }, render);`],
  ])('rejects a page with %s', (_name, source) => {
    expect(page(source).length).toBeGreaterThan(0);
  });

  it('finds unguarded files anywhere in an app folder, and leaves the core screens alone', () => {
    const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'colonyhub-coverage-'));
    const write = (file: string, source: string) => {
      fs.mkdirSync(path.dirname(path.join(appDir, file)), { recursive: true });
      fs.writeFileSync(path.join(appDir, file), source);
    };
    try {
      write('page.tsx', 'export default function Page() {}');
      write('articles/[id]/page.tsx', 'export default function Page() {}');
      write('api/articles/route.ts', 'export async function GET() {}');
      write('contoh/helper.ts', 'export const GET = 1;');
      expect(checkApp(appDir)).toEqual({ files: [], problems: [] });

      const unguarded = [
        '(bisnis)/kol/page.tsx',
        'api/(grup)/business/leads/route.ts',
        'api/business/leads/[id]/route.ts',
        'api/laporan/route.ts',
        'finance/invoices/[id]/print/page.tsx',
        'finance/page.tsx',
      ];
      for (const file of unguarded) {
        write(file, file.endsWith('page.tsx') ? 'export default function Page() {}' : 'export async function GET() {}');
      }
      const { files, problems } = checkApp(appDir);
      expect(files).toEqual(unguarded);
      expect(problems).toHaveLength(unguarded.length);
    } finally {
      fs.rmSync(appDir, { recursive: true, force: true });
    }
  });
});
