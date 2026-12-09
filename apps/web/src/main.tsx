import { Connections } from "./features/Connections";
import React from "react";
import ReactDOM from "react-dom/client";
import {
  createBrowserRouter,
  RouterProvider,
  Navigate,
} from "react-router-dom";
import { Providers } from "./app/context";
import { Shell } from "./app/Shell";
import { Dashboard } from "./features/Dashboard";
import { Invoices } from "./features/Invoices";
import { Review } from "./features/Review";
import { Transactions } from "./features/Transactions";
import { Costs } from "./features/Costs";
import { Digests } from "./features/Digests";
import "./styles.css";
const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      { path: "dashboard", element: <Dashboard /> },
      { path: "invoices", element: <Invoices /> },
      { path: "invoices/:id", element: <Review /> },
      { path: "costs", element: <Costs /> },
      {
        path: "transactions",
        element: <Transactions />,
      },
      {
        path: "connections",
        element: <Connections />,
      },
      {
        path: "digests",
        element: <Digests />,
      },
      { path: "*", element: <Navigate to="/dashboard" replace /> },
    ],
  },
]);
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Providers>
      <RouterProvider router={router} future={{ v7_startTransition: true }} />
    </Providers>
  </React.StrictMode>,
);
