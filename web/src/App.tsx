import { Navigate, Route, Routes } from "react-router-dom"
import { DeskPage } from "./pages/DeskPage"
import { LoginPage } from "./pages/LoginPage"
import { useAppSelector } from "./store"

export function App() {
  const token = useAppSelector((state) => state.session.token)
  return (
    <Routes>
      <Route path="/" element={token ? <Navigate to="/desk" replace /> : <LoginPage />} />
      <Route path="/desk" element={token ? <DeskPage /> : <Navigate to="/" replace />} />
      <Route path="*" element={<Navigate to={token ? "/desk" : "/"} replace />} />
    </Routes>
  )
}
