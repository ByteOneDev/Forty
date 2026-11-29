import './styles/global.css';
import { SettingsProvider } from './state/settings-context';
import { CourseProvider } from './state/course-context';
import { GuardProvider } from './state/guard-context';
import { Layout } from './components/Layout';

export function App() {
  return (
    <SettingsProvider>
      <GuardProvider>
        <CourseProvider>
          <Layout />
        </CourseProvider>
      </GuardProvider>
    </SettingsProvider>
  );
}
