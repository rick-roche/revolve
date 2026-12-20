import { NativeTabs } from "expo-router/unstable-native-tabs";
import { Platform } from "react-native";
import { primaryTabs } from "../../src/navigation/primary-tabs";

const androidTabIcons = {
  index: require("../../assets/tab-icons/home.png"),
  library: require("../../assets/tab-icons/library.png"),
  search: require("../../assets/tab-icons/search.png"),
  mixes: require("../../assets/tab-icons/mixes.png"),
};

export default function TabLayout() {
  return (
    <NativeTabs minimizeBehavior="never">
      {primaryTabs.map(({ name, title, sf }) => (
        <NativeTabs.Trigger key={name} name={name} options={{
          title,
          icon: Platform.select({ ios: { sf }, android: { src: androidTabIcons[name] }, default: { sf } }),
        }} />
      ))}
    </NativeTabs>
  );
}
