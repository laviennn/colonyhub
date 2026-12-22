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
  const isGuarded = (expression: ts.Expression | undefined) => {
    if (!guardImported || !expression || !ts.isCallExpression(expression)) return false;
    if (!ts.isIdentifier(expression.expression) || expression.expression.text !== guard) return false;
    const options = expression.arguments[0];
    if (!options || !ts.isObjectLiteralExpression(options)) return false;
    const names = options.properties.map((property) => property.name?.getText(tree));
    return (names.includes('menu') && names.includes('action')) || (isRoute && names.includes('authorize'));
  };

  let exported = 0;
  const check = (name: string, expression: ts.Expression | undefined) => {
    if (isRoute ? !HTTP_METHODS.has(name) : name !== 'default' && name !== 'generateMetadata') return;
    exported += 1;
    if (!isGuarded(expression)) report(`${name} must be exported as ${guard}(...)`);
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
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) check(declaration.name.text, declaration.initializer);
        else report('write each export by its own name');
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
  ])('rejects a route with %s', (_name, source) => {
    expect(route(source).length).toBeGreaterThan(0);
  });

  it.each([
    ['a function', 'export default async function Page() { return null; }'],
    ['an arrow function', 'export default async () => null;'],
    ['a page from another file', "export { default } from './view';"],
    ['the wrong guard', `${ROUTE}export default businessRoute({ menu: 'insights', action: 'view' });`],
    ['metadata read before the guard', `${PAGE}export async function generateMetadata() {}\nexport default businessPage({ menu: 'insights', action: 'view' }, render);`],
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
