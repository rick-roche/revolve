import * as SecureStore from "expo-secure-store";
import { createSecureCredentialStore } from "../../application/secure-credential-store";

export const secureCredentialStore = createSecureCredentialStore({
  getItemAsync: SecureStore.getItemAsync,
  setItemAsync: SecureStore.setItemAsync,
  deleteItemAsync: SecureStore.deleteItemAsync,
});
