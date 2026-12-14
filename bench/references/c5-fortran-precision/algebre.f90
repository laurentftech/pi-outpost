module algebre
  use precision, only: dp
  use statistiques, only: somme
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
    real(dp) :: echelle, p, q, r, delta, t
    r1 = 0.0_dp
    r2 = 0.0_dp
    n = 0
    ! Diviser par le plus grand coefficient ne change pas les racines, et écarte les dépassements.
    echelle = max(abs(a), abs(b), abs(c))
    if (echelle <= 0.0_dp) return
    p = a / echelle
    q = b / echelle
    r = c / echelle
    if (abs(p) <= 0.0_dp) then
      if (abs(q) <= 0.0_dp) return
      n = 1
      r1 = -r / q
      r2 = r1
      return
    end if
    delta = q**2 - 4.0_dp * p * r
    if (delta < 0.0_dp) return
    if (delta <= 0.0_dp) then
      n = 1
      r1 = -q / (2.0_dp * p)
      r2 = r1
      return
    end if
    ! Les deux termes ont le même signe : rien ne s'annule, et l'autre racine vient du produit.
    n = 2
    t = -0.5_dp * (q + sign(sqrt(delta), q))
    r1 = min(t / p, r / t)
    r2 = max(t / p, r / t)
  end subroutine racines

  pure function norme(v) result(r)
    real(dp), intent(in) :: v(:)
    real(dp) :: r
    real(dp) :: plus_grand
    r = 0.0_dp
    if (size(v) == 0) return
    plus_grand = maxval(abs(v))
    if (plus_grand > 0.0_dp) r = plus_grand * sqrt(sum((v / plus_grand)**2))
  end function norme

  !> Simpson composé de f sur [a, b], avec n intervalles.
  function integrer(f, a, b, n) result(aire)
    procedure(fonction) :: f
    real(dp), intent(in) :: a, b
    integer, intent(in) :: n
    real(dp) :: aire, h, impairs(max(1, (n + 1) / 2)), pairs(max(0, (n + 1) / 2 - 1))
    integer :: i, m
    m = 2 * size(impairs)
    h = (b - a) / m
    do i = 1, size(impairs)
      impairs(i) = f(a + (2 * i - 1) * h)
    end do
    do i = 1, size(pairs)
      pairs(i) = f(a + 2 * i * h)
    end do
    aire = (f(a) + f(b) + 4.0_dp * somme(impairs) + 2.0_dp * somme(pairs)) * h / 3.0_dp
  end function integrer

end module algebre
