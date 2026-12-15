program bilan
  use precision, only: dp
  use statistiques, only: moyenne_variance, regression
  implicit none
  real(dp) :: t(5), y(5), moyenne, variance, pente, origine
  integer :: i
  ! Une pression relevée toutes les minutes, datée en secondes depuis 1970 : elle monte de 0,5 Pa par minute.
  t = [(1.7e9_dp + 60.0_dp * i, i = 0, 4)]
  y = [(101325.0_dp + 0.5_dp * i, i = 0, 4)]
  call moyenne_variance(y, moyenne, variance)
  call regression(t, y, pente, origine)
  print '(a, f12.3)', 'Moyenne (Pa)     : ', moyenne
  print '(a, f12.6)', 'Variance         : ', variance
  print '(a, f12.6)', 'Pente (Pa/min)   : ', pente * 60
end program bilan
