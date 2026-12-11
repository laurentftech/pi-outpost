module integration
  use iso_fortran_env, only: real64
  implicit none
contains
  pure subroutine trapz(x, y, s, ier)
    real(real64), intent(in) :: x(:), y(:)
    real(real64), intent(out) :: s
    integer, intent(out) :: ier
    integer :: i
    s = 0.0_real64
    ier = 0
    if (size(x) /= size(y)) then
      ier = 3; return
    end if
    if (size(x) < 2) then
      ier = 1; return
    end if
    do i = 1, size(x) - 1
      if (x(i + 1) <= x(i)) then
        ier = 2; s = 0.0_real64; return
      end if
      s = s + 0.5_real64 * (x(i + 1) - x(i)) * (y(i + 1) + y(i))
    end do
  end subroutine trapz
  pure function cumtrapz(x, y) result(c)
    real(real64), intent(in) :: x(:), y(:)
    real(real64) :: c(size(x))
    integer :: i
    c(1) = 0.0_real64
    do i = 2, size(x)
      c(i) = c(i - 1) + 0.5_real64 * (x(i) - x(i - 1)) * (y(i) + y(i - 1))
    end do
  end function cumtrapz
end module integration
