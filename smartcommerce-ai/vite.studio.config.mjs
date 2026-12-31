import {defineConfig} from "vite";
import {fileURLToPath} from "node:url";
export default defineConfig({
  root:fileURLToPath(new URL("./provider-reference/studio-ui/",import.meta.url)),
  base:"/",
  publicDir:false,
  build:{outDir:fileURLToPath(new URL("./dist/equipment-studio/",import.meta.url)),emptyOutDir:true}
});
