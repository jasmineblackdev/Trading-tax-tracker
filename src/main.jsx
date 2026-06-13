import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";

// Full-page background to match the app's paper tone.
document.body.style.margin = "0";
document.body.style.background = "#f3f0e7";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
