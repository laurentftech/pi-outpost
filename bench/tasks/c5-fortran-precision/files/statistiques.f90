module statistiques
  use precision, only: dp
  implicit none
  private
  public :: somme, moyenne_variance, regression
contains

  pure function somme(x) result(s)
    real(dp), intent(in) :: x(:)
    real(dp) :: s
    integer :: i
    s = 0.0
    do i = 1, size(x)
      s = s + x(i)
    end do
  end function somme

  pure subroutine moyenne_variance(x, moyenne, variance)
    real(dp), intent(in) :: x(:)
    real(dp), intent(out) :: moyenne, variance
    integer :: n
    n = size(x)
    moyenne = somme(x) / n
    variance = (somme(x**2) - n * moyenne**2) / (n - 1)
  end subroutine moyenne_variance

  !> Droite des moindres carrés : y = pente * x + origine.
  pure subroutine regression(x, y, pente, origine)
    real(dp), intent(in) :: x(:), y(:)
    real(dp), intent(out) :: pente, origine
    integer :: n
    n = size(x)
    pente = (n * somme(x * y) - somme(x) * somme(y)) / (n * somme(x**2) - somme(x)**2)
    origine = (somme(y) - pente * somme(x)) / n
  end subroutine regression

end module statistiques
