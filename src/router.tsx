import { createHashHistory, createRootRoute, createRoute, createRouter, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { settingsSearch } from "@/lib/settings-tabs";
import { transactionsSearch } from "@/lib/transactions-search";
import { AccountsPage } from "@/pages/accounts";
import { BudgetPage } from "@/pages/budget";
import { CategoriesPage } from "@/pages/categories";
import { NicknamesPage } from "@/pages/nicknames";
import { ReviewPage } from "@/pages/review";
import { SettingsPage } from "@/pages/settings";
import { TransactionsPage } from "@/pages/transactions";
import { TransfersPage } from "@/pages/transfers";

const rootRoute = createRootRoute({ component: AppShell });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/transactions" });
  },
});

const transactionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/transactions",
  component: () => <TransactionsPage search={transactionsRoute.useSearch()} />,
  validateSearch: transactionsSearch,
});

const budgetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/budget",
  component: BudgetPage,
});

const nicknamesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/nicknames",
  component: NicknamesPage,
});

const reviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/review",
  component: ReviewPage,
});

const transfersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/transfers",
  component: TransfersPage,
});

const categoriesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/categories",
  component: CategoriesPage,
});

const accountsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/accounts",
  component: AccountsPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: SettingsPage,
  validateSearch: settingsSearch,
});

export const routeTree = rootRoute.addChildren([
  indexRoute,
  transactionsRoute,
  budgetRoute,
  reviewRoute,
  transfersRoute,
  nicknamesRoute,
  categoriesRoute,
  accountsRoute,
  settingsRoute,
]);

export const router = createRouter({ routeTree, history: createHashHistory() });
