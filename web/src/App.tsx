import { LinkProvider } from "@astryxdesign/core/Link";
import { Theme } from "@astryxdesign/core/theme";
import { ToastViewport } from "@astryxdesign/core/Toast";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { lazy, Suspense, useCallback } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { RouterLink } from "./components/RouterLink";
import { Shell, type ColorMode } from "./components/Shell";
import { LibraryProvider } from "./lib/library";
import { STORAGE_KEYS, useStoredState } from "./lib/storage";
import { BookDetailPage } from "./pages/BookDetail";
import { BrowsePage } from "./pages/Browse";
import { HomePage } from "./pages/Home";
import { NotFoundPage } from "./pages/NotFound";

const ReaderPage = lazy(() => import("./pages/Reader").then(module => ({ default: module.ReaderPage })));

export function App() {
  const [storedMode, setStoredMode] = useStoredState<ColorMode | null>(STORAGE_KEYS.theme, null);
  const mode: ColorMode = storedMode ?? "light";
  const toggleMode = useCallback(() => setStoredMode(mode === "dark" ? "light" : "dark"), [mode, setStoredMode]);

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Theme theme={neutralTheme} mode={mode}>
        <LinkProvider component={RouterLink}>
          <ToastViewport position="bottomEnd">
            <LibraryProvider>
              <Routes>
                <Route
                  path="/read/:id"
                  element={
                    <Suspense fallback={null}>
                      <ReaderPage />
                    </Suspense>
                  }
                />
                <Route
                  element={
                    <Shell mode={mode} onToggleMode={toggleMode}>
                      <Outlet />
                    </Shell>
                  }
                >
                  <Route path="/" element={<Navigate to="/home" replace />} />
                  <Route path="/home" element={<HomePage />} />
                  <Route path="/browse" element={<BrowsePage />} />
                  <Route path="/book/:id" element={<BookDetailPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Routes>
            </LibraryProvider>
          </ToastViewport>
        </LinkProvider>
      </Theme>
    </BrowserRouter>
  );
}
