import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { SharedChatPage } from "./Share";
import "./style.css";
const shareMatch = location.pathname.match(/^\/share\/([0-9a-f-]{36})\/?$/i);
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {shareMatch ? <SharedChatPage shareId={shareMatch[1]} /> : <App />}
  </React.StrictMode>
);
