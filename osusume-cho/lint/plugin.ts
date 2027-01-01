// おすすめ帳だけのルール。汎用のルール（React・a11y・TanStack Query）は .oxlintrc.json で使っている
import { coreNoThrow } from "./rules/core-no-throw.ts";
import { corePurity } from "./rules/core-purity.ts";
import { disableNeedsReason } from "./rules/disable-needs-reason.ts";
import { layerImports } from "./rules/layer-imports.ts";
import { noDirectNavigation } from "./rules/no-direct-navigation.ts";
import { noDirectNetwork } from "./rules/no-direct-network.ts";
import { noDirectStorage } from "./rules/no-direct-storage.ts";
import { noInsourceTest } from "./rules/no-insource-test.ts";
import { noSkipOnly } from "./rules/no-skip-only.ts";
import { noTestFileInDomain } from "./rules/no-test-file-in-domain.ts";
import { sqlNeedsUserId } from "./rules/sql-needs-user-id.ts";
import { sqlOnlyInIo } from "./rules/sql-only-in-io.ts";
import { workerLayers } from "./rules/worker-layers.ts";

export default {
  meta: { name: "osusume" },
  rules: {
    "core-no-throw": coreNoThrow,
    "core-purity": corePurity,
    "disable-needs-reason": disableNeedsReason,
    "layer-imports": layerImports,
    "no-direct-navigation": noDirectNavigation,
    "no-direct-network": noDirectNetwork,
    "no-direct-storage": noDirectStorage,
    "no-insource-test": noInsourceTest,
    "no-skip-only": noSkipOnly,
    "no-test-file-in-domain": noTestFileInDomain,
    "sql-needs-user-id": sqlNeedsUserId,
    "sql-only-in-io": sqlOnlyInIo,
    "worker-layers": workerLayers,
  },
};
