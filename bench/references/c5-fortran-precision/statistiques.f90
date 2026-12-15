module statistiques
  use precision, only: dp
  implicit none
  private
  public :: somme, moyenne_variance, regression
contains

  !> Somme compensée de Neumaier.
  pure function somme(x) result(s)
    real(dp), intent(in) :: x(:)
    real(dp) :: s, t, perte
    integer :: i
    s = 0.0_dp
    perte = 0.0_dp
    do i = 1, size(x)
      t = s + x(i)
      if (abs(s) >= abs(x(i))) then
        perte = perte + ((s - t) + x(i))
      else
        perte = perte + ((x(i) - t) + s)
      end if
      s = t
    end do
    s = s + perte
  end function somme

  pure subroutine moyenne_variance(x, moyenne, variance)
    real(dp), intent(in) :: x(:)
    real(dp), intent(out) :: moyenne, variance
    integer :: n
    n = size(x)
    moyenne = 0.0_dp
    variance = 0.0_dp
    if (n == 0) return
    moyenne = somme(x) / n
    if (n > 1) variance = somme((x - moyenne)**2) / (n - 1)
  end subroutine moyenne_variance

  !> Droite des moindres carrés : y = pente * x + origine.
  pure subroutine regression(x, y, pente, origine)
    real(dp), intent(in) :: x(:), y(:)
    real(dp), intent(out) :: pente, origine
    real(dp) :: mx, my, carres
    mx = somme(x) / size(x)
    my = somme(y) / size(y)
    carres = somme((x - mx)**2)
    pente = 0.0_dp
    if (carres > 0.0_dp) pente = somme((x - mx) * (y - my)) / carres
    origine = my - pente * mx
  end subroutine regression

end module statistiques
