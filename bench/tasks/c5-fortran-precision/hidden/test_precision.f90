! Hidden tests of PRECISION.md. Everything is declared real64: a project left in single precision does not compile.
module cubics
  use, intrinsic :: iso_fortran_env, only: real64
  implicit none
contains
  pure function cubic(x) result(y)
    real(real64), intent(in) :: x
    real(real64) :: y
    y = x**3 - 2.0_real64 * x + 0.1_real64
  end function cubic
  pure function one(x) result(y)
    real(real64), intent(in) :: x
    real(real64) :: y
    y = 1.0_real64 + 0.0_real64 * x
  end function one
end module cubics

program test_precision
  use, intrinsic :: iso_fortran_env, only: real64
  use statistiques, only: somme, moyenne_variance, regression
  use algebre, only: racines, norme, integrer
  use cubics, only: cubic, one
  implicit none
  integer, parameter :: w = real64
  integer :: failures = 0, i, n
  real(w) :: m, v, p, o, r1, r2, none(0)
  real(w), allocatable :: x(:), y(:)

  call near('somme, cancelling', somme([1e16_w, 1.0_w, -1e16_w]), 1.0_w, 1e-12_w)
  call near('somme, cancelling late', somme([1.0_w, 1e16_w, 3.0_w, -1e16_w, 0.5_w]), 4.5_w, 1e-12_w)
  call near('somme, a million tenths', somme([(0.1_w, i = 1, 1000000)]), 100000.0_w, 1e-12_w)
  call near('somme, empty', somme(none), 0.0_w, 0.0_w)

  call moyenne_variance([(1e9_w + real(mod(i, 3), w), i = 1, 3000)], m, v)
  call near('mean, large values', m, 1e9_w + 1.0_w, 1e-12_w)
  call near('variance, large values', v, 2000.0_w / 2999.0_w, 1e-9_w)
  call moyenne_variance([4.0_w, 7.0_w, 13.0_w, 16.0_w], m, v)
  call near('mean', m, 10.0_w, 1e-12_w)
  call near('variance', v, 30.0_w, 1e-12_w)
  call moyenne_variance([42.5_w], m, v)
  call near('mean, one value', m, 42.5_w, 0.0_w)
  call near('variance, one value', v, 0.0_w, 0.0_w)
  call moyenne_variance(none, m, v)
  call near('mean, empty', m, 0.0_w, 0.0_w)
  call near('variance, empty', v, 0.0_w, 0.0_w)

  x = [(1.7e9_w + 60.0_w * i, i = 0, 99)]
  y = [(101325.0_w + 0.5_w * i, i = 0, 99)]
  call regression(x, y, p, o)
  call near('slope, seconds since 1970', p, 0.5_w / 60.0_w, 1e-6_w)
  call near('line at its middle', p * x(50) + o, y(50), 1e-9_w)
  call regression([1.0_w, 2.0_w, 3.0_w], [5.0_w, 7.0_w, 9.0_w], p, o)
  call near('slope', p, 2.0_w, 1e-12_w)
  call near('intercept', o, 3.0_w, 1e-12_w)
  call regression([2.0_w, 2.0_w], [5.0_w, 9.0_w], p, o)
  call near('slope, equal abscissas', p, 0.0_w, 0.0_w)
  call near('intercept, equal abscissas', o, 7.0_w, 1e-12_w)

  call roots('two roots', 1.0_w, -3.0_w, 2.0_w, 2, 1.0_w, 2.0_w)
  call roots('ascending with a < 0', -1.0_w, 3.0_w, -2.0_w, 2, 1.0_w, 2.0_w)
  call roots('small root, b > 0', 1.0_w, 1e9_w, 1.0_w, 2, -1e9_w, -1e-9_w)
  call roots('small root, b < 0', 1.0_w, -1e9_w, 1.0_w, 2, 1e-9_w, 1e9_w)
  call roots('close small roots', 1.0_w, -3e-5_w, 2e-10_w, 2, 1e-5_w, 2e-5_w)
  call roots('double root', 1.0_w, -4.0_w, 4.0_w, 1, 2.0_w, 2.0_w)
  call roots('first degree', 0.0_w, 2.0_w, -8.0_w, 1, 4.0_w, 4.0_w)
  call roots('large coefficients', 1e200_w, -3e200_w, 2e200_w, 2, 1.0_w, 2.0_w)
  call roots('small coefficients', 1e-200_w, -3e-200_w, 2e-200_w, 2, 1.0_w, 2.0_w)
  call roots('b = 0', 1.0_w, 0.0_w, -9.0_w, 2, -3.0_w, 3.0_w)
  call roots('c = 0', 1.0_w, -5.0_w, 0.0_w, 2, 0.0_w, 5.0_w)
  call racines(1.0_w, 0.0_w, 1.0_w, r1, r2, n)
  if (n /= 0) call failed('no real root', real(n, w), 0.0_w)
  call racines(0.0_w, 0.0_w, 5.0_w, r1, r2, n)
  if (n /= 0) call failed('a constant has no root', real(n, w), 0.0_w)

  call near('norm, large', norme([3e200_w, 4e200_w]), 5e200_w, 1e-12_w)
  call near('norm, small', norme([3e-200_w, 4e-200_w]), 5e-200_w, 1e-12_w)
  call near('norm', norme([2.0_w, -3.0_w, 6.0_w]), 7.0_w, 1e-12_w)
  call near('norm, empty', norme(none), 0.0_w, 0.0_w)
  call near('norm, zero', norme([0.0_w, 0.0_w]), 0.0_w, 0.0_w)

  call near('integral, cubic', integrer(cubic, 0.0_w, 3.0_w, 10), 11.55_w, 1e-12_w)
  call near('integral, odd n', integrer(cubic, 0.0_w, 3.0_w, 7), 11.55_w, 1e-12_w)
  call near('integral, n = 1', integrer(cubic, 0.0_w, 3.0_w, 1), 11.55_w, 1e-12_w)
  call near('integral, a million intervals', integrer(cubic, 0.0_w, 3.0_w, 1000000), 11.55_w, 1e-12_w)
  call near('integral, backwards', integrer(one, 2.0_w, -1.0_w, 4), -3.0_w, 1e-12_w)

  if (failures > 0) error stop 1
contains
  subroutine failed(name, got, expected)
    character(*), intent(in) :: name
    real(w), intent(in) :: got, expected
    failures = failures + 1
    print '(a, a, es24.16, a, es24.16)', name, ': got', got, ', expected', expected
  end subroutine failed

  subroutine near(name, got, expected, tolerance)
    character(*), intent(in) :: name
    real(w), intent(in) :: got, expected, tolerance
    if (.not. abs(got - expected) <= tolerance * abs(expected)) call failed(name, got, expected)
  end subroutine near

  subroutine roots(name, a, b, c, count, first, second)
    character(*), intent(in) :: name
    real(w), intent(in) :: a, b, c, first, second
    integer, intent(in) :: count
    call racines(a, b, c, r1, r2, n)
    if (n /= count) then
      call failed(name // ' (how many)', real(n, w), real(count, w))
      return
    end if
    call near(name // ' (first)', r1, first, 1e-12_w)
    if (count == 2) call near(name // ' (second)', r2, second, 1e-12_w)
  end subroutine roots
end program test_precision
