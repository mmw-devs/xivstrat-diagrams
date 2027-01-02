import { createApp } from "vue";
import { RootApp, createRootHost } from "./platform/appEntry";
import { editorHostKey } from "./platform/host";
import "./style.css";

const app = createApp(RootApp);
app.provide(editorHostKey, createRootHost());
app.mount("#app");
