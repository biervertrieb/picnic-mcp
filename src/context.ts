import { loadConfig, type AppConfig } from "./config.js";
import {
  PicnicGateway,
  type PicnicAccess,
} from "./tools/client.js";
import { ConfirmationStore } from "./tools/confirmations.js";
import { MutationCoordinator } from "./tools/mutation-coordinator.js";

export type AppContext = {
  picnic: PicnicAccess;
  confirmations: ConfirmationStore;
  mutations: MutationCoordinator;
};

export function createAppContext(clientConfig: AppConfig = loadConfig()): AppContext {
  return {
    picnic: new PicnicGateway(clientConfig),
    confirmations: new ConfirmationStore(),
    mutations: new MutationCoordinator(),
  };
}
