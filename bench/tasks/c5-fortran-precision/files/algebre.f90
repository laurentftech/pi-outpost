module algebre
  use precision, only: dp
  implicit none
  private
  public :: racines, norme, integrer, fonction

  abstract interface
    pure function fonction(x) result(y)
      import :: dp
      real(dp), intent(in) :: x
      real(dp) :: y
    end function fonction
  end interface
contains

  !> Racines réelles de a x**2 + b x + c.
  pure subroutine racines(a, b, c, r1, r2, n)
    real(dp), intent(in) :: a, b, c
    real(dp), intent(out) :: r1, r2
    integer, intent(out) :: n
    real(dp) :: delta
    delta = b**2 - 4.0 * a * c
    r1 = 0.0
    r2 = 0.0
    if (delta < 0.0) then
      n = 0
    else if (delta < 1.0e-6) then
      n = 1
      r1 = -b / (2.0 * a)
      r2 = r1
    else
      n = 2
      r1 = (-b - sqrt(delta)) / (2.0 * a)
      r2 = (-b + sqrt(delta)) / (2.0 * a)
    end if
  end subroutine racines

  pure function norme(v) result(r)
    real(dp), intent(in) :: v(:)
    real(dp) :: r
    r = sqrt(sum(v * v))
  end function norme

  !> Simpson composé de f sur [a, b], avec n intervalles.
  function integrer(f, a, b, n) result(aire)
    procedure(fonction) :: f
    real(dp), intent(in) :: a, b
    integer, intent(in) :: n
    real(dp) :: aire, h, x
    integer :: i
    h = (b - a) / n
    aire = f(a) + f(b)
    x = a
    do i = 1, n - 1
      x = x + h
      if (mod(i, 2) == 1) then
        aire = aire + 4.0 * f(x)
      else
        aire = aire + 2.0 * f(x)
      end if
    end do
    aire = aire * h * 0.333333
  end function integrer

end module algebre
