import { defineComponent } from "vue";
import { css } from "@emotion/css";
import { colors } from "@/styles/tokens";
import { EnhancementView } from "@/components/meta/EnhancementView";

const App = defineComponent({
  name: "App",
  setup() {
    return () => (
      <div class={rootStyle}>
        <EnhancementView />
      </div>
    );
  },
});

export default App;

const rootStyle = css({
  position: "fixed",
  inset: 0,
  display: "flex",
  color: colors.text,
  background: colors.bg,
  paddingTop: "env(safe-area-inset-top)",
  paddingBottom: "env(safe-area-inset-bottom)",
  paddingLeft: "env(safe-area-inset-left)",
  paddingRight: "env(safe-area-inset-right)",
});
