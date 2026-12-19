import { createContext, useContext, type Dispatch, type SetStateAction } from 'react';

const TabBarVisibilityContext = createContext<Dispatch<SetStateAction<boolean>> | null>(null);

export function useTabBarVisibilitySetter() {
  const setTabBarVisible = useContext(TabBarVisibilityContext);
  if (!setTabBarVisible) {
    throw new Error('useTabBarVisibilitySetter must be used within TabBarVisibilityContext');
  }
  return setTabBarVisible;
}

export { TabBarVisibilityContext };
