import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initPrimaryColor } from "@/hooks/use-primary-color";
import { initTextSize } from "@/hooks/use-text-size";
import { router } from "@/router";
import "@/index.css";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

initTextSize();
initPrimaryColor();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
