import './styles/global.css';
import { SettingsProvider } from './state/settings-context';
import { CourseProvider } from './state/course-context';
import { Layout } from './components/Layout';

export function App() {
  return (
    <SettingsProvider>
      <CourseProvider>
        <Layout />
      </CourseProvider>
    </SettingsProvider>
  );
}
